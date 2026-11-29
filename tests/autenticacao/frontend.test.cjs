const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { JSDOM, VirtualConsole } = require("jsdom"),
  fs = require("node:fs"),
  path = require("node:path");
const read = (f) => fs.readFileSync(path.resolve("frontend", f), "utf8");
function ambiente(t) {
  const errors = [],
    vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e.message));
  const dom = new JSDOM('<body><form id="loginForm"></form></body>', {
      url: "https://erp.example.test/mobile/app.html",
      runScripts: "outside-only",
      virtualConsole: vc,
    }),
    w = dom.window;
  w.Response = Response;
  w.Headers = Headers;
  t.after(() => w.close());
  return { w, errors };
}
function mobile(t) {
  const f = ambiente(t);
  f.w.localStorage.setItem("pethub_mobile_token", "token-teste");
  f.w.eval(read("mobile/services/api.js"));
  f.w.eval(read("mobile/services/auth.js"));
  return f;
}
for (const status of [429, 500, 502, 503])
  test(
    "mobile conserva token e sinaliza reconexão em HTTP " + status,
    async (t) => {
      const { w, errors } = mobile(t);
      w.fetch = async () =>
        new Response(JSON.stringify({ mensagem: "temporário" }), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      const r = await w.MobileAuth.verificarSessao();
      assert.equal(r.__offline, true);
      assert.equal(w.MobileAuth.getToken(), "token-teste");
      assert.ok(!w.location.search.includes("logout"));
      assert.equal(errors.length, 0);
      w.fetch = async () =>
        new Response(JSON.stringify({ id: 1, nome: "Gestor", empresaId: 1 }), {
          headers: { "Content-Type": "application/json" },
        });
      assert.equal((await w.MobileAuth.verificarSessao()).empresaId, 1);
    },
  );
test("mobile timeout cancela chamada sem apagar token", async (t) => {
  const { w } = mobile(t);
  w.fetch = (url, options) =>
    new Promise((r, reject) =>
      options.signal.addEventListener("abort", () =>
        reject(new DOMException("timeout", "AbortError")),
      ),
    );
  await assert.rejects(
    w.MobileApi.request("/api/usuarios/me", {
      timeoutMs: 5,
      noAutoRedirect: true,
    }),
    (e) => e.offline === true,
  );
  assert.equal(w.MobileAuth.getToken(), "token-teste");
});
test("mobile envia logout com Authorization no cabeçalho e não dentro do JSON", async (t) => {
  const { w } = mobile(t);
  let req;
  w.fetch = async (url, o) => {
    req = o;
    return new Response("{}", {
      headers: { "Content-Type": "application/json" },
    });
  };
  await w.MobileAuth.logout();
  assert.equal(req.headers.Authorization, "Bearer token-teste");
  assert.ok(!JSON.parse(req.body).headers);
  assert.equal(w.MobileAuth.getToken(), null);
});
test("mobile expiração confirmada encerra verificação; 401 genérico não limpa token", async (t) => {
  const { w } = mobile(t);
  w.fetch = async () =>
    new Response(
      JSON.stringify({
        expirado: true,
        sessionInvalid: true,
        mensagem: "Token expirado",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  assert.equal(await w.MobileAuth.verificarSessao(), null);
  w.fetch = async () =>
    new Response("{}", {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  await assert.rejects(w.MobileApi.request("/api/privado"));
  assert.equal(w.MobileAuth.getToken(), "token-teste");
});
test("desktop 503/502/429 e falha de rede não provocam redirect ou repetição sem filtros", async (t) => {
  const { w, errors } = ambiente(t);
  w.eval(read("api/api-client.js") + "\nwindow.Client=ApiClient;");
  for (const status of [429, 502, 503]) {
    let calls = 0;
    w.fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ mensagem: "aguarde" }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    };
    await assert.rejects(
      w.Client.getProdutos({ tipo: "servico", offset: 1000 }),
      (e) => e.status === status,
    );
    assert.equal(calls, 1);
    assert.equal(errors.length, 0);
    assert.equal(w.location.pathname, "/mobile/app.html");
  }
  w.fetch = async () => {
    throw new TypeError("offline");
  };
  await assert.rejects(w.Client.request("/itens"), (e) => e.offline === true);
});
test("limitador libera fila após erro síncrono e cancela itens ainda em espera", async (t) => {
  const { w } = ambiente(t);
  let n = 0;
  w.fetch = () => {
    n++;
    if (n === 1) throw Error("erro síncrono");
    return Promise.resolve({ ok: true });
  };
  w.eval(read("components/fetch-ratelimiter.js"));
  await assert.rejects(w.fetch("/api/um"));
  assert.equal((await w.fetch("/api/dois")).ok, true);
  const ctrl = new w.AbortController();
  ctrl.abort();
  await assert.rejects(
    w.fetch("/api/tres", { signal: ctrl.signal }),
    (e) => e.name === "AbortError",
  );
  assert.equal(n, 2);
});
test("reconexão do mobile agenda nova validação após 503 mesmo sem evento online", async (t) => {
  const { w } = ambiente(t);
  const timers = [];
  w.setTimeout = (fn, ms) => {
    timers.push({ fn, ms });
    return timers.length;
  };
  w.clearTimeout = () => {};
  let vezes = 0,
    init = 0;
  w.MobileAuth = {
    verificarSessao: async () =>
      ++vezes === 1 ? { __offline: true } : { id: 1, empresaId: 1 },
  };
  w._initApp = async () => {
    init++;
  };
  w._showLogin = () => assert.fail("não deve mostrar login");
  const s = read("mobile/app.js"),
    a = s.indexOf("  let limparReconexao"),
    b = s.indexOf("  /* ── Carregar Página", a);
  w.eval(s.slice(a, b));
  await w._aguardarReconexao("dashboard");
  assert.equal(timers[0].ms, 3000);
  await timers.shift().fn();
  assert.equal(init, 0);
  await timers.shift().fn();
  assert.equal(init, 1);
});
test("resposta HTML 200 inesperada é falha da API e não logout no mobile", async (t) => {
  const { w, errors } = mobile(t);
  w.fetch = async () =>
    new Response("<!DOCTYPE html><p>gateway</p>", {
      headers: { "Content-Type": "text/html" },
    });
  assert.equal((await w.MobileAuth.verificarSessao()).__offline, true);
  assert.equal(w.MobileAuth.getToken(), "token-teste");
  assert.equal(errors.length, 0);
});
