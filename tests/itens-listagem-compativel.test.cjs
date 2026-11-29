const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  { createRequire } = require("node:module"),
  { fixture } = require("./multiempresa/fixture.cjs");
function pesquisaCom(codigos) {
  const file = path.resolve("backend/services/buscaItens.js"),
    real = createRequire(file),
    module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    module,
    exports: module.exports,
    console: { warn() {} },
    require: (n) => {
      if (n === "./codigosComerciais/servico") {
        if (codigos instanceof Error) throw codigos;
        return codigos;
      }
      return real(n);
    },
  });
  return module.exports;
}
test("listagem padrão não consulta pacote opcional de códigos comerciais", async () => {
  let chamadas = 0;
  const p = pesquisaCom({
    paraModel: () => {
      chamadas++;
      throw Error("Não deve ser usado sem busca");
    },
  });
  assert.equal(await p.ampliarBuscaComercial({}, null, 1, ""), null);
  assert.equal(chamadas, 0);
});
test("busca básica funciona com módulo ausente, API antiga ou tabelas auxiliares indisponíveis", async () => {
  const original = { nome: "Ração" },
    ausente = Object.assign(Error("Módulo opcional ausente"), {
      code: "MODULE_NOT_FOUND",
    });
  for (const api of [
    ausente,
    {},
    { paraModel: () => ({}) },
    {
      paraModel: () => ({
        busca: async () => {
          throw Object.assign(Error("Tabela auxiliar ausente"), {
            code: "ER_NO_SUCH_TABLE",
          });
        },
      }),
    },
  ])
    assert.equal(
      await pesquisaCom(api).ampliarBuscaComercial({}, original, 1, "ração"),
      original,
    );
});
test("código comercial instalado continua ampliando a busca", async () => {
  const expected = { id: "item-a" };
  let argumentos;
  const p = pesquisaCom({
    paraModel: () => ({
      busca: async (...args) => {
        argumentos = args;
        return expected;
      },
    }),
  });
  assert.equal(await p.ampliarBuscaComercial({}, null, 7, "00023"), expected);
  assert.deepEqual(Array.from(argumentos), [null, "itens", 7, "00023"]);
});
test("API com três JWTs mantém produtos não publicados no E-commerce e não mistura empresas", async (t) => {
  const f = await fixture(t);
  const code = f.load("backend/services/codigosComerciais/servico.js");
  delete code.paraModel;
  for (const emp of [1, 2, 3]) {
    const r = await f.api(emp, "/api/itens?limit=1000&offset=0&empresa_id=2");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.length, 1);
    assert.equal(r.body[0].empresa_id, emp);
    assert.equal(r.body[0].id, "produto-" + emp);
    const busca = await f.api(emp, "/api/itens?q=exclusivo");
    assert.equal(busca.status, 200);
    assert.equal(busca.body.length, 1);
    assert.equal(busca.body[0].empresa_id, emp);
  }
  assert.equal((await f.api(null, "/api/itens")).status, 401);
});
test("paginação carrega todos os 1005 itens da empresa sem pular nomes repetidos", async (t) => {
  const f = await fixture(t);
  await f.ERP.Produto.destroy({ where: { empresa_id: 1 } });
  await f.ERP.Produto.bulkCreate(
    Array.from({ length: 1005 }, (_, i) => ({
      id: "lote-" + String(i).padStart(5, "0"),
      nome: "Mesmo nome",
      empresa_id: 1,
      tipo: "produto",
      preco: 10,
    })),
  );
  const itens = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await f.api(
      1,
      "/api/itens?excludeAgrupamento=MEDICAMENTOS&limit=1000&offset=" + offset,
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    itens.push(...r.body);
    if (r.body.length < 1000) break;
  }
  assert.equal(itens.length, 1005);
  assert.equal(new Set(itens.map((p) => p.id)).size, 1005);
  assert.ok(itens.every((p) => p.empresa_id === 1));
  assert.equal(itens[0].id, "lote-00000");
  assert.equal(itens.at(-1).id, "lote-01004");
});
test("E-commerce instalado e publicado não restringe catálogo do ERP aos itens publicados", async (t) => {
  const f = await fixture(t),
    express = require("express");
  const app = express();
  app.use(express.json());
  app.use(require("cookie-parser")());
  const auth = f.load("backend/middleware/authUser.js"),
    mod = f.load("backend/ecommerce/index.js");
  const s = mod.instalar(app, {
    ERP: f.ERP,
    authUser: auth.authUser,
    authAdmin: (req, res) => res.sendStatus(401),
  });
  await f.db.sync();
  await s.m.Loja.create({
    empresa_id: 1,
    slug: "empresa-a",
    estado: "publicado",
    plano: "erp_ecommerce",
    publicado: {},
  });
  await s.m.Publicacao.create({
    id: require("node:crypto").randomUUID(),
    empresa_id: 1,
    produto_id: "produto-1",
    ativo: true,
  });
  await f.ERP.Produto.create({
    id: "produto-fora-da-loja",
    nome: "Privado ERP",
    tipo: "produto",
    preco: 20,
    empresa_id: 1,
  });
  await f.ERP.Produto.create({
    id: "servico-erp",
    nome: "Banho",
    tipo: "servico",
    preco: 50,
    empresa_id: 1,
  });
  app.use("/api/itens", f.load("backend/routes/itemRoutes.js"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  for (const emp of [1, 2, 3]) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/itens",
      { headers: { Authorization: "Bearer " + f.tokens[emp] } },
    );
    assert.equal(res.status, 200, await res.clone().text());
    const rows = await res.json();
    assert.ok(rows.every((p) => p.empresa_id === emp));
    if (emp === 1)
      assert.deepEqual(
        new Set(rows.map((p) => p.id)),
        new Set(["produto-1", "produto-fora-da-loja", "servico-erp"]),
      );
    else assert.equal(rows.length, 1);
  }
});
