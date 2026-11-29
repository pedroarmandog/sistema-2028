const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("./fixture.cjs");
test("salvar e editar plano funciona sem colunas opcionais do cadastro de produto, com preço em reais e vírgula", async (t) => {
  const f = await preparar(t),
    q = f.db.getQueryInterface(),
    table = f.ERP.Produto.getTableName();
  await f.ERP.Produto.update({ preco: 75 }, { where: { id: "banho-1" } });
  await q.removeColumn(table, "imagemVersoes");
  await q.removeColumn(table, "duracaoHoras");
  const b = {
    nome: "Plano de teste",
    valor: "239,90",
    validade: 30,
    renovavel: true,
    ativo: true,
    descricao: "Teste de compatibilidade",
    itens: [{ servicoId: "banho-1", quantidade: 1, duracao: 60 }],
  };
  const r = await f.call(1, "planos", "POST", b);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(Number(r.body.valor), 239.9);
  assert.equal(r.body.dados.normal, 75);
  assert.equal(r.body.dados.itens[0].nome, "Banho 1");
  const edit = await f.call(1, "planos/" + r.body.id, "PUT", {
    ...b,
    nome: "Plano atualizado",
  });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal(
    (await f.s.m.Plano.findByPk(r.body.id)).nome,
    "Plano atualizado",
  );
  const cruzado = await f.call(2, "planos", "POST", b);
  assert.equal(cruzado.status, 404);
  assert.equal(await f.s.m.Plano.count({ where: { empresa_id: 2 } }), 0);
});
