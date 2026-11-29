const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  { DataTypes: D } = require("sequelize"),
  { fixture } = require("./fixture.cjs"),
  P = require("../../backend/services/precisaoEstoque");
test("precisão de estoque aceita decimal mais amplo e nunca propõe reduzir escala/faixa", () => {
  for (const type of [
    "DECIMAL(15,3)",
    "DECIMAL(18,3)",
    "DECIMAL(24,6)",
    "NUMERIC(20,4) UNSIGNED",
  ])
    assert.equal(P.compativel(type), true, type);
  assert.equal(P.compativel("DECIMAL(10,2)"), false);
  assert.equal(P.compativel("INTEGER"), false);
  assert.deepEqual(P.destino("DECIMAL(18,2)"), {
    precisao: 19,
    escala: 3,
    inteiros: 16,
    unsigned: false,
  });
  assert.equal(P.destino("BIGINT UNSIGNED").inteiros, 20);
  assert.equal(P.destino("DECIMAL(10,6)").escala, 6);
  assert.throws(() => P.destino("VARCHAR(30)"));
  assert.throws(() => P.destino("DECIMAL(65,60)"));
});
test("preflight conserva bloqueio de inteiros, mas aceita DECIMAL compatível mais amplo", async (t) => {
  const f = await fixture(t),
    q = f.db.getQueryInterface(),
    original = q.describeTable.bind(q);
  q.describeTable = async (table) => {
    const s = await original(table);
    if (table === "itens") s.estoqueAtual.type = "DECIMAL(18,3)";
    return s;
  };
  assert.equal(
    (await require("../../backend/ecommerce/preflight").verificar(f.db)).ok,
    true,
  );
  q.describeTable = async (table) => {
    const s = await original(table);
    if (table === "itens") s.estoqueAtual.type = "INTEGER";
    return s;
  };
  await assert.rejects(
    require("../../backend/ecommerce/preflight").verificar(f.db),
    /DECIMAL/,
  );
});
async function legado(t) {
  const f = await fixture(t),
    q = f.db.getQueryInterface();
  for (const table of ["entradas_mercadoria", "saidas_mercadoria"])
    await q.createTable(table, {
      id: { type: D.INTEGER, primaryKey: true },
      descricao: { type: D.STRING },
    });
  await f.ERP.Venda.create({
    id: 91,
    empresa_id: 1,
    cliente: "Teste legado",
    status: "pago",
    totalPago: 25,
    itens: [],
    totais: { totalGeral: 25 },
  });
  for (const col of [
    "estoqueProcessado",
    "status_fiscal",
    "modo_emissao",
    "indicador_presenca",
  ])
    await q.removeColumn("vendas", col);
  await q.changeColumn("itens", "estoqueAtual", {
    type: D.DECIMAL(10, 2),
    allowNull: true,
    defaultValue: 0,
  });
  await f.ERP.HistoricoEstoque.create({
    produtoId: "kg",
    produtoNome: "Ração teste",
    dataMovimento: new Date("2026-11-28T10:00:00Z"),
    operacao: "saida",
    estoqueAnterior: 15.75,
    quantidade: 0.75,
    novoEstoque: 15,
    observacao: "Histórico anterior",
  });
  for (const col of ["estoque_anterior", "quantidade", "novo_estoque"])
    await q.changeColumn("historico_estoque", col, {
      type: D.DECIMAL(10, 2),
      allowNull: true,
      defaultValue: 0,
    });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pethub-ecom-preparacao-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { ...f, dir };
}
test("preparação completa: backup verificado antes da ampliação, saldos/histórico/vendas/lojas preservados e repetível", async (t) => {
  const f = await legado(t),
    script = require("../../backend/scripts/preparar-ecommerce"),
    q = f.db.getQueryInterface();
  const antes = await f.ERP.Produto.findAll({
      attributes: ["id", "empresa_id", "estoqueAtual", "preco"],
      raw: true,
    }),
    lojas = await f.m.Loja.count(),
    historico = await f.ERP.HistoricoEstoque.findAll({ raw: true });
  await assert.rejects(script.executar(f.db), /DECIMAL/);
  assert.equal((await q.describeTable("vendas")).estoqueProcessado, undefined);
  const r = await script.executar(f.db, {
    prepararBase: true,
    backupDir: f.dir,
  });
  assert.equal(r.ok, true);
  assert.ok(r.backup);
  assert.ok(fs.existsSync(r.backup.arquivo));
  const lines = zlib
    .gunzipSync(fs.readFileSync(r.backup.arquivo))
    .toString()
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.ok(lines.some((x) => x.tabela === "vendas" && x.registro?.id === 91));
  assert.equal(fs.statSync(r.backup.arquivo).mode & 0o777, 0o600);
  assert.deepEqual(
    await f.ERP.Produto.findAll({
      attributes: ["id", "empresa_id", "estoqueAtual", "preco"],
      raw: true,
    }),
    antes,
  );
  assert.equal(await f.m.Loja.count(), lojas);
  assert.deepEqual(
    await f.ERP.HistoricoEstoque.findAll({ raw: true }),
    historico,
  );
  const v = await f.ERP.Venda.findByPk(91);
  assert.equal(v.status, "pago");
  assert.equal(Number(v.totalPago), 25);
  assert.equal(v.estoqueProcessado, false);
  assert.equal(v.status_fiscal, null);
  assert.equal(v.modo_emissao, null);
  assert.equal(v.indicador_presenca, null);
  assert.equal(
    (await require("../../backend/ecommerce/preflight").verificar(f.db)).ok,
    true,
  );
  const again = await script.executar(f.db, {
    prepararBase: true,
    backupDir: f.dir,
  });
  assert.equal(again.backup, undefined);
  assert.equal(await f.ERP.Venda.count(), 1);
  assert.equal(fs.readdirSync(f.dir).length, 2);
  const pedido = await f.s.pedido(await f.s.loja(1), f.body());
  assert.equal(pedido.pedido.estado, "aguardando");
  await f.s.mudarPedido(1, pedido.pedido.id, { acao: "confirmar" }, 1);
  assert.equal(
    Number((await f.ERP.Produto.findByPk("kg")).estoqueAtual),
    14.75,
  );
  assert.equal((await f.ERP.Venda.findByPk(91)).status, "pago");
  const express = require("express"),
    app = express();
  app.use(
    require("../../backend/ecommerce/http").criar(f.s, {
      authUser: (req, res, next) => {
        req.user = { id: 1, empresaId: 1 };
        next();
      },
      authAdmin: (req, res, next) => {
        req.adminId = 1;
        next();
      },
      disponivel: async () =>
        !!(await f.m.Loja.findOne({ attributes: ["empresa_id"] })),
      baseURL: "http://localhost",
    }).router,
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  for (const endpoint of ["indicadores", "empresas?offset=0"]) {
    const response = await fetch(
      "http://127.0.0.1:" +
        server.address().port +
        "/api/ecommerce/admin/" +
        endpoint,
    );
    assert.equal(response.status, 200, endpoint);
    assert.ok(await response.json());
  }
});
test("falha ao criar backup impede qualquer DDL e deixa estrutura/dados intactos", async (t) => {
  const f = await legado(t),
    q = f.db.getQueryInterface(),
    file = path.join(f.dir, "arquivo");
  fs.writeFileSync(file, "não é pasta");
  await assert.rejects(
    require("../../backend/services/backupPreparacaoEcommerce").criar(
      f.db,
      ["itens"],
      path.resolve(__dirname, "../../frontend/backup-privado.gz"),
    ),
    /pasta pública/,
  );
  let changes = 0;
  const original = q.changeColumn.bind(q);
  q.changeColumn = async (...a) => {
    changes++;
    return original(...a);
  };
  await assert.rejects(
    require("../../backend/scripts/preparar-ecommerce").executar(f.db, {
      prepararBase: true,
      backupDir: file,
    }),
  );
  assert.equal(changes, 0);
  assert.equal((await q.describeTable("vendas")).estoqueProcessado, undefined);
  assert.equal(await f.ERP.Venda.count(), 1);
});
test("auditoria bloqueia fração que seria arredondada antes de alterar qualquer coluna", async (t) => {
  let ddl = 0;
  await assert.rejects(
    require("../../backend/scripts/preparar-granel").planejar({
      getQueryInterface: () => ({
        describeTable: async () => ({ estoqueAtual: { type: "DOUBLE" } }),
        changeColumn: async () => ddl++,
      }),
      query: async () => [[{ invalidos: 1 }]],
    }),
    /arredondar/,
  );
  assert.equal(ddl, 0);
});
