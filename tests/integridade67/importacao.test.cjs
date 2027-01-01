const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture, load } = require("./fixture.cjs");
const { DataTypes: D } = require("sequelize");
async function setup(t) {
  const f = await fixture(t);
  const Empresa = f.db.define("EmpresaImportacaoTeste", { nome: D.STRING });
  await Empresa.sync();
  await Empresa.bulkCreate([
    { id: 1, nome: "Teste A" },
    { id: 2, nome: "Teste B" },
  ]);
  const banco = load("backend/services/importacao/modelos.js", {
    "../../models/Cliente": { sequelize: f.db },
  });
  await banco.preparar();
  await banco.Centro.create({ empresa_id: 1, descricao: "Loja", slug: "loja" });
  const servico = load("backend/services/importacao/servico.js", {
    "../../models/Cliente": { Cliente: f.m.Cliente },
    "../../models/Produto": f.m.Produto,
    "../../models": { Empresa },
    "../../models/HistoricoEstoque": f.m.HistoricoEstoque,
    "./modelos": banco,
  });
  async function lote(id, dados, existente) {
    await banco.Lote.create({
      id,
      empresa_id: 1,
      usuario_id: 1,
      tipo: "produtos",
      expira: new Date(Date.now() + 60000),
      dados: JSON.stringify([
        {
          linha: 2,
          hash: id,
          acao: existente ? "atualizar" : "criar",
          existente: existente && String(existente.id),
          versao: existente?.updatedAt?.toISOString(),
          dados: { centroResultado: "Loja", ...dados },
        },
      ]),
    });
  }
  return { ...f, banco, servico, lote };
}
test("confirmação da planilha atualiza cadastro sem sobrescrever o saldo existente", async (t) => {
  const f = await setup(t),
    p = await f.product("p", 1, {
      codigoBarras: "789123",
      centroResultado: "Loja",
    });
  await f.lote(
    "planilha-edicao",
    { nome: "Nome da planilha", codigoBarras: "789123", estoqueAtual: 0 },
    p,
  );
  assert.equal(
    (await f.servico.confirmar("produtos", 1, 1, "planilha-edicao", {}))
      .atualizados,
    1,
  );
  await p.reload();
  assert.equal(p.nome, "Nome da planilha");
  assert.equal(Number(p.estoqueAtual), 50);
  assert.equal(await f.m.HistoricoEstoque.count(), 0);
  await assert.rejects(
    f.servico.confirmar("produtos", 2, 1, "planilha-edicao", {}),
    /não encontrada/,
  );
});
test("confirmação da planilha registra o saldo inicial na mesma transação e é idempotente", async (t) => {
  const f = await setup(t);
  await f.lote("planilha-criacao", {
    nome: "Produto novo",
    codigoBarras: "789124",
    estoqueAtual: 50,
  });
  const r = await f.servico.confirmar("produtos", 1, 1, "planilha-criacao", {});
  assert.equal(r.criados, 1);
  assert.equal(
    (await f.servico.confirmar("produtos", 1, 1, "planilha-criacao", {}))
      .criados,
    1,
  );
  const p = await f.m.Produto.findOne({ where: { codigoBarras: "789124" } });
  assert.equal(Number(p.estoqueAtual), 50);
  const h = await f.m.HistoricoEstoque.findAll({ where: { produtoId: p.id } });
  assert.equal(h.length, 1);
  assert.equal(Number(h[0].estoqueAnterior), 0);
  assert.equal(Number(h[0].novoEstoque), 50);
});
test("falha após movimentação inicial da planilha reverte produto e histórico", async (t) => {
  const f = await setup(t);
  await f.lote("planilha-falha", {
    nome: "Não deve persistir",
    codigoBarras: "789125",
    estoqueAtual: 50,
  });
  f.banco.Linha.addHook("beforeCreate", "falha-teste", () => {
    throw Error("falha simulada");
  });
  await assert.rejects(
    f.servico.confirmar("produtos", 1, 1, "planilha-falha", {}),
    /falha simulada/,
  );
  assert.equal(await f.m.Produto.count(), 0);
  assert.equal(await f.m.HistoricoEstoque.count(), 0);
  assert.equal((await f.banco.Lote.findByPk("planilha-falha")).resultado, null);
});
