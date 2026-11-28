process.env.NODE_ENV = "production";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  express = require("express"),
  cookieParser = require("cookie-parser"),
  jwt = require("jsonwebtoken"),
  crypto = require("node:crypto"),
  vm = require("node:vm"),
  fs = require("node:fs");
const { fixture } = require("./helpers/cliente-portal-fixture");
async function servidor(t) {
  const f = await fixture(t);
  let perms = ["atendimento.agenda", "cliente.editar", "configuracoes.empresa"];
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const authERP = (req, res, next) => {
    if (!/^Bearer gestor-[12]$/.test(req.get("authorization") || ""))
      return res.sendStatus(401);
    req.user = { id: 9, empresaId: Number(req.get("authorization").slice(-1)) };
    next();
  };
  const permissao =
    (...keys) =>
    (req, res, next) =>
      keys.some((k) => perms.includes(k))
        ? next()
        : res.status(403).json({ erro: "Sem permissão" });
  const r = require("../backend/routes/clientePortalRoutes").criarRotas(f.p, {
    authERP,
    permissao,
  });
  app.use("/api/cliente-app", r.tutor);
  app.use("/api/cliente-portal", r.gestor);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = "http://127.0.0.1:" + server.address().port;
  async function call(
    path,
    { method = "GET", body, cookie, csrf, gestor, custom = true } = {},
  ) {
    const h = {};
    if (custom) h["X-PetHub-Cliente"] = "1";
    if (cookie) h.Cookie = cookie;
    if (csrf) h["X-Cliente-CSRF"] = csrf;
    if (gestor) h.Authorization = "Bearer gestor-" + gestor;
    if (body) h["Content-Type"] = "application/json";
    const r = await fetch(base + "/api/" + path, {
      method,
      headers: h,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: r.status,
      headers: r.headers,
      data: await r.json().catch(() => null),
    };
  }
  const a = await f.ativar(),
    b = await f.ativar(2, 2, "bia@example.com");
  return {
    ...f,
    base,
    call,
    a,
    b,
    auth: a.cookie.name + "=" + a.cookie.value,
    authB: b.cookie.name + "=" + b.cookie.value,
    setPerms: (v) => (perms = v),
  };
}
test("HTTP: login distinto, cookie/CSRF obrigatórios, respostas sem cache e CRUD protegido contra IDs de outro tutor", async (t) => {
  const f = await servidor(t),
    { call, auth, a } = f;
  assert.equal((await call("cliente-app/pets")).status, 401);
  const rows = await call("cliente-app/pets", { cookie: auth });
  assert.equal(rows.status, 200);
  assert.match(rows.headers.get("cache-control"), /no-store/);
  assert.equal(rows.data.length, 1);
  assert.equal(rows.data[0].id, 1);
  assert.ok(!JSON.stringify(rows.data).includes("SEGREDO"));
  assert.equal(
    (
      await call("cliente-app/pets", {
        method: "POST",
        cookie: auth,
        body: { nome: "Lua", especie: "Gato" },
      })
    ).status,
    403,
  );
  const created = await call("cliente-app/pets", {
    method: "POST",
    cookie: auth,
    csrf: a.login.csrf,
    body: { nome: "Lua", especie: "Gato" },
  });
  assert.equal(created.status, 200);
  const foreign = await call("cliente-app/pets/2", {
    method: "PUT",
    cookie: auth,
    csrf: a.login.csrf,
    body: { nome: "Hack", etag: "inventado" },
  });
  assert.equal(foreign.status, 404);
  assert.equal(
    (await call("cliente-app/pets/3/fotos", { cookie: auth })).status,
    404,
  );
  assert.equal(
    (await call("cliente-app/pets/2/vacinas", { cookie: auth })).status,
    404,
  );
  assert.equal(
    (
      await call("cliente-app/logout", {
        method: "POST",
        cookie: auth,
        body: {},
        custom: false,
      })
    ).status,
    403,
  );
});
test("HTTP: somente gestor autorizado ativa contas e altera regras; escopo da empresa obrigatório no backend", async (t) => {
  const f = await servidor(t),
    { call } = f;
  assert.equal(
    (await call("cliente-portal/clientes/1", { cookie: f.auth })).status,
    401,
  );
  assert.equal(
    (await call("cliente-portal/clientes/2", { gestor: 1 })).status,
    404,
  );
  const r = await call("cliente-portal/clientes/1", { gestor: 1 });
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.data).includes("senha_hash"));
  assert.ok(!JSON.stringify(r.data).includes("token_hash"));
  assert.equal(
    (
      await call("cliente-portal/clientes/1/convite", {
        gestor: 1,
        method: "POST",
        body: { email: "x@example.com" },
        custom: false,
      })
    ).status,
    403,
  );
  f.setPerms(["financeiro.caixa"]);
  assert.equal(
    (await call("cliente-portal/config", { gestor: 1 })).status,
    403,
  );
  assert.equal(
    (await call("cliente-portal/solicitacoes", { gestor: 1 })).status,
    403,
  );
  assert.equal(
    (await call("cliente-portal/clientes/1", { gestor: 1 })).status,
    403,
  );
});
test("HTTP: solicitar/aprovar somente cria o agendamento oficial após aprovação, com notificação no tutor correto", async (t) => {
  const f = await servidor(t),
    { call } = f;
  const body = {
    petId: 1,
    servicoId: "banho",
    data: "2026-11-18",
    hora: "10:00",
    idempotencia: crypto.randomUUID(),
  };
  const p = await call("cliente-app/solicitacoes", {
    method: "POST",
    cookie: f.auth,
    csrf: f.a.login.csrf,
    body,
  });
  assert.equal(p.status, 200);
  assert.equal(await f.ERP.Agendamento.count(), 0);
  assert.equal(
    (
      await call("cliente-app/solicitacoes/" + p.data.id + "/acao", {
        method: "POST",
        cookie: f.authB,
        csrf: f.b.login.csrf,
        body: { acao: "cancelar", versao: 1 },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await call("cliente-portal/solicitacoes/" + p.data.id + "/acao", {
        method: "POST",
        gestor: 2,
        body: { acao: "aceitar", versao: 1 },
      })
    ).status,
    404,
  );
  const ok = await call("cliente-portal/solicitacoes/" + p.data.id + "/acao", {
    method: "POST",
    gestor: 1,
    body: { acao: "aceitar", versao: 1 },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.estado, "CONFIRMADA");
  const n = await call("cliente-app/notificacoes", { cookie: f.auth }),
    other = await call("cliente-app/notificacoes", { cookie: f.authB });
  assert.equal(n.data.itens.length, 1);
  assert.equal(other.data.itens.length, 0);
  await call(
    "cliente-portal/agendamentos/" + ok.data.agendamentoId + "/comunicado",
    { method: "PUT", gestor: 1, body: { texto: "Bobby ficou ótimo!" } },
  );
  const history = await call("cliente-app/agendamentos", { cookie: f.auth });
  assert.equal(history.data[0].comunicado, "Bobby ficou ótimo!");
});
test("HTTP: portal desativado bloqueia sessão e pedidos; logout encerra sessão no servidor", async (t) => {
  const f = await servidor(t),
    cfg = await f.p.config(1);
  await cfg.update({ ativo: false });
  assert.equal(
    (await f.call("cliente-app/pets", { cookie: f.auth })).status,
    403,
  );
  await cfg.update({ ativo: true });
  const logout = await f.call("cliente-app/logout", {
    method: "POST",
    cookie: f.auth,
    body: {},
  });
  assert.equal(logout.status, 200);
  assert.equal(
    (await f.call("cliente-app/pets", { cookie: f.auth })).status,
    401,
  );
});
test("HTTP: SSE informa apenas revisão e encerra sem expor tokens ou dados de outro tutor", async (t) => {
  const f = await servidor(t),
    r = await fetch(f.base + "/api/cliente-app/eventos", {
      headers: { Cookie: f.auth },
    });
  assert.match(r.headers.get("content-type"), /text\/event-stream/);
  const reader = r.body.getReader();
  let s = "";
  while (!s.includes("data:"))
    s += Buffer.from((await reader.read()).value).toString();
  assert.match(s, /revisao/);
  assert.ok(!s.includes("Bia"));
  assert.ok(!s.includes("token"));
  await reader.cancel();
});
test("middleware ERP real rejeita token de tutor mesmo com chave administrativa por engano", async () => {
  const source = fs.readFileSync(
      require.resolve("../backend/middleware/authUser"),
      "utf8",
    ),
    secret = "chave-administrativa-teste",
    exports = {};
  const ctx = {
    require: (id) =>
      id === "jsonwebtoken"
        ? jwt
        : id === "crypto"
          ? require("node:crypto")
          : id === "../controllers/acessosController"
            ? { SESSAO_TIMEOUT_MS: 86400000 }
            : id === "../models"
              ? {}
              : require(id),
    module: { exports },
    exports,
    process: { env: { JWT_USER_SECRET: secret } },
    console,
    Map,
    Date,
    Number,
    Array,
    JSON,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(source, ctx);
  let status;
  const req = {
    headers: {
      authorization:
        "Bearer " +
        jwt.sign({ id: 123, empresaId: 1, token_use: "tutor" }, secret),
    },
    cookies: {},
  };
  await ctx.module.exports.authUser(
    req,
    {
      set: () => {},
      status: (n) => {
        status = n;
        return { json: () => {} };
      },
    },
    () => assert.fail("Não pode autenticar como gestor"),
  );
  assert.equal(status, 401);
});
test("push rejeita URLs arbitrárias/SSRF e só aceita endpoints conhecidos com chaves válidas", () => {
  const {
    validarSubscription,
  } = require("../backend/services/clientePortal/notificacoes");
  const keys = { p256dh: "A".repeat(87), auth: "A".repeat(22) };
  assert.equal(
    validarSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      keys,
    }).endpoint,
    "https://fcm.googleapis.com/fcm/send/test",
  );
  for (const endpoint of [
    "http://fcm.googleapis.com/a",
    "https://127.0.0.1/a",
    "https://example.com/a",
    "https://fcm.googleapis.com.evil.test/a",
    "https://user:pass@fcm.googleapis.com/a",
    "https://fcm.googleapis.com:444/a",
  ])
    assert.throws(() => validarSubscription({ endpoint, keys }));
});
test("cache do PWA gestor também exclui rotas privadas do novo portal e mantém seu escopo", () => {
  const s = fs.readFileSync(
    require.resolve("../frontend/mobile/service-worker.js"),
    "utf8",
  );
  assert.match(s, /url\.pathname\.startsWith\(["']\/api\/cliente-portal["']\)/);
  assert.match(s, /name.startsWith\("pethub-mobile-"\)/);
  assert.ok(!s.includes("name.startsWith('pethub-cliente-')"));
});
