const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../..");
async function pagina(t, { id = "60002", postHandler } = {}) {
  const dom = new JSDOM(
      fs.readFileSync(
        path.join(root, "frontend/compras/entrada-manual.html"),
        "utf8",
      ),
      {
        url:
          "https://pethub.test/compras/entrada-manual.html" +
          (id ? "?id=" + id : ""),
        runScripts: "outside-only",
        pretendToBeVisual: true,
      },
    ),
    w = dom.window;
  t.after(() => w.close());
  const errors = [],
    calls = [],
    intervalos = [],
    timers = [];
  w.console = { log() {}, debug() {}, warn() {}, error() {} };
  w.alert = () => {};
  w.requestAnimationFrame = (fn) => fn();
  w.setTimeout = (fn, ms) => {
    timers.push({ fn, ms });
    return timers.length;
  };
  w.setInterval = (fn, ms) => {
    intervalos.push({ fn, ms });
    return intervalos.length;
  };
  w.addEventListener("error", (e) => {
    errors.push(e.error);
    e.preventDefault();
  });
  const entrada = {
    id: 60002,
    fornecedor: "Fornecedor",
    numero: "655076",
    serie: "1",
    dataEmissao: "2026-04-16",
    dataEntrada: "2026-12-08",
    itens: Array.from({ length: 4 }, (_, i) => ({
      id: 1796742732034,
      codigo: String(i),
      descricao: "Produto " + i,
      quantidade: 1,
      fator: 1,
      unitario: 10,
      totalBruto: 10,
      ...(i === 0 ? { produtoId: "produto-1", matchedId: "produto-1" } : {}),
    })),
  };
  w.sessionStorage.setItem(
    "entradaImported",
    JSON.stringify({
      numero: "NOTA-ANTIGA",
      items: [{ descricao: "Item de outra nota" }],
    }),
  );
  w.sessionStorage.setItem("entradaImported_auto", "1");
  w.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (/\/api\/entrada\/manual/.test(url) && options.method)
      return postHandler
        ? postHandler(url, options)
        : new Response(
            JSON.stringify({
              ...entrada,
              ...JSON.parse(options.body),
              id: 60002,
              estoqueProcessado: true,
            }),
            { status: 200 },
          );
    if (String(url).endsWith("/api/entrada/manual/60002"))
      return new Response(JSON.stringify(entrada));
    return new Response("[]");
  };
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/components/quantidades.js"),
      "utf8",
    ),
  );
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/compras/entrada-manual.js"),
      "utf8",
    ),
  );
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { w, errors, calls, intervalos, timers, entrada };
}
test("reabrir por ID ignora sessão antiga, usa linhas únicas e altera somente o item escolhido sem erro de dashboard", async (t) => {
  const f = await pagina(t),
    { w } = f;
  assert.deepEqual(f.errors, []);
  assert.equal(w.currentEntradaId, 60002);
  assert.equal(w.document.querySelector("#numero").value, "655076");
  const itens = w.itensEntrada;
  assert.equal(itens.length, 4);
  assert.equal(new Set(itens.map((i) => i.id)).size, 4);
  assert.equal(itens[0].produtoId, "produto-1");
  const campo = w.document.querySelectorAll(
    'input[data-field="quantidade"]',
  )[2];
  campo.value = "6";
  campo.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.deepEqual(
    Array.from(w.itensEntrada, (i) => i.quantidade),
    [1, 1, 6, 1],
  );
  assert.deepEqual(f.errors, []);
});
test("finalização bloqueia clique repetido e autosave, não lança estoque no navegador e conserva ID após sucesso", async (t) => {
  let release;
  const pending = new Promise((r) => (release = r)),
    f = await pagina(t, {
      postHandler: async (url, o) => {
        await pending;
        return new Response(
          JSON.stringify({
            ...JSON.parse(o.body),
            id: 60002,
            estoqueProcessado: true,
          }),
        );
      },
    }),
    { w } = f;
  const first = w.finalizarEntrada();
  const second = w.finalizarEntrada();
  await w.salvarRascunhoSilencioso();
  for (const timer of f.intervalos) timer.fn();
  await second;
  assert.equal(f.calls.filter((c) => c.options.method === "PUT").length, 1);
  assert.equal(w.document.getElementById("btnFinalizar").disabled, true);
  release();
  await first;
  await w.salvarRascunhoSilencioso();
  assert.equal(f.calls.filter((c) => c.options.method === "PUT").length, 1);
  assert.ok(
    !f.calls.some((c) => /\/api\/itens/.test(c.url) && c.options.method),
  );
  assert.equal(w.currentEntradaId, 60002);
  assert.equal(w.document.getElementById("btnFinalizar").disabled, true);
  assert.deepEqual(f.errors, []);
});
test("erro ao finalizar mantém o rascunho e permite nova tentativa sem criar outro lançamento", async (t) => {
  const f = await pagina(t, {
    postHandler: () =>
      new Response(JSON.stringify({ error: "Falha simulada de banco" }), {
        status: 500,
      }),
  });
  await f.w.finalizarEntrada();
  assert.equal(f.w.currentEntradaId, 60002);
  assert.equal(f.w.document.getElementById("btnFinalizar").disabled, false);
  assert.equal(f.w.itensEntrada.length, 4);
  assert.ok(f.w.document.body.textContent.includes("Falha simulada de banco"));
  assert.ok(
    !f.calls.some((c) => c.options.method === "POST" && /entrada/.test(c.url)),
  );
});
test("finalizar aguarda rascunho em andamento e usa o mesmo ID sem concorrência", async (t) => {
  let release;
  const gate = new Promise((r) => (release = r));
  let n = 0;
  const f = await pagina(t, {
    postHandler: async (url, o) => {
      const body = JSON.parse(o.body);
      if (++n === 1) await gate;
      return new Response(
        JSON.stringify({
          ...body,
          id: 60002,
          estoqueProcessado: body.situacao === "concluido",
        }),
      );
    },
  });
  const save = f.w.salvarRascunhoSilencioso();
  const finish = f.w.finalizarEntrada();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 1);
  release();
  await save;
  await finish;
  assert.equal(n, 2);
  const writes = f.calls.filter((c) => c.options.method === "PUT");
  assert.ok(writes.every((c) => c.url === "/api/entrada/manual/60002"));
  assert.equal(JSON.parse(writes[0].options.body).situacao, "pendente");
  assert.equal(JSON.parse(writes[1].options.body).situacao, "concluido");
});
test("resposta sem confirmação de estoque não dispara criação de produtos pelo navegador", async (t) => {
  const f = await pagina(t, {
    postHandler: () =>
      new Response(JSON.stringify({ id: 60002, situacao: "concluido" })),
  });
  await f.w.finalizarEntrada();
  assert.equal(f.w.currentEntradaId, 60002);
  assert.equal(f.w.document.getElementById("btnFinalizar").disabled, false);
  assert.ok(
    !f.calls.some((c) => /\/api\/itens/.test(c.url) && c.options.method),
  );
  assert.ok(
    f.w.document.body.textContent.includes("não confirmou a finalização"),
  );
});

test("exclusão recusada pelo servidor preserva formulário, itens e ID em edição", async (t) => {
  const f = await pagina(t, {
    postHandler: () =>
      new Response(
        JSON.stringify({ error: "Estoque insuficiente para excluir." }),
        { status: 409 },
      ),
  });
  f.w.confirmar = async () => true;
  await f.w.excluirNota();
  assert.equal(f.w.currentEntradaId, 60002);
  assert.equal(f.w.itensEntrada.length, 4);
  assert.equal(f.w.document.getElementById("numero").value, "655076");
  assert.ok(
    f.w.document.body.textContent.includes(
      "Estoque insuficiente para excluir.",
    ),
  );
});
test("exclusão de nota legada confirmada limpa formulário e informa preservação do estoque", async (t) => {
  const f = await pagina(t, {
    postHandler: () =>
      new Response(JSON.stringify({ success: true, estoquePreservado: true })),
  });
  let aviso = "";
  f.w.confirmar = async (msg) => {
    aviso = msg;
    return true;
  };
  await f.w.excluirNota();
  assert.ok(aviso.includes("mantendo o estoque atual"));
  assert.equal(f.w.currentEntradaId, null);
  assert.equal(f.w.itensEntrada.length, 0);
  assert.ok(
    f.w.document.body.textContent.includes("estoque atual foi mantido"),
  );
});
