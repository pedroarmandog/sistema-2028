const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
test("migração aceita exportação legada de DescontoRelacao e CategoriaFinanceira registrada fora do índice", async (t) => {
  const f = await fixture(t),
    M = f.load("backend/services/multiempresa/migracao.js");
  const erp = {
    ...f.ERP,
    DescontoRelacao: {
      DescontoRelacao: f.ERP.DescontoRelacao,
      sequelize: f.db,
    },
  };
  delete erp.CategoriaFinanceira;
  const antes = await f.ERP.GrupoCliente.count();
  const d = await M.executar(erp);
  assert.equal(d.aplicado, false);
  assert.equal(await f.ERP.GrupoCliente.count(), antes);
  const a = await M.executar(erp, { aplicar: true });
  assert.equal(a.aplicado, true);
  assert.equal((await M.executar(erp, { aplicar: true })).aplicado, true);
  assert.equal(typeof erp.DescontoRelacao.getTableName, "undefined");
});
test("model inválido interrompe migração antes de alterar schema", async (t) => {
  const f = await fixture(t),
    M = f.load("backend/services/multiempresa/migracao.js");
  const antes = await f.db.getQueryInterface().showAllTables();
  const banco = {
    models: {},
    getQueryInterface() {
      throw Error("DDL/consulta não deveria ter começado");
    },
  };
  await assert.rejects(
    M.executar({ ...f.ERP, sequelize: banco }, { aplicar: true }),
    /Modelo Sequelize obrigatório inválido ou ausente: GrupoCliente/,
  );
  assert.deepEqual(await f.db.getQueryInterface().showAllTables(), antes);
});
test("retomada de migração parcial adiciona coluna posterior sem apagar dados nem atribuir proprietário", async (t) => {
  const f = await fixture(t),
    M = f.load("backend/services/multiempresa/migracao.js");
  await f.ERP.Periodicidade.create({
    descricao: "Legado preservado",
    dias: 30,
  });
  await f.db
    .getQueryInterface()
    .removeColumn(f.ERP.Periodicidade.getTableName(), "empresa_id");
  const erp = {
    ...f.ERP,
    DescontoRelacao: {
      DescontoRelacao: f.ERP.DescontoRelacao,
      sequelize: f.db,
    },
  };
  delete erp.CategoriaFinanceira;
  const d = await M.executar(erp);
  assert.ok(
    d.estruturas.some(
      (x) => x.tabela === "periodicidades" && x.adicionar === "empresa_id",
    ),
  );
  await M.executar(erp, { aplicar: true });
  const row = await f.ERP.Periodicidade.findOne({
    where: { descricao: "Legado preservado" },
  });
  assert.ok(row);
  assert.equal(row.empresa_id, null);
  await M.executar(erp, { aplicar: true });
  assert.equal(
    await f.ERP.Periodicidade.count({
      where: { descricao: "Legado preservado" },
    }),
    1,
  );
});
