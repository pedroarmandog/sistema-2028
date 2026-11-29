const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("./fixture.cjs");
test("banco legado sem estoqueProcessado: contratar, reler, receber e renovar preservam cobrança e idempotência", async (t) => {
  const f = await preparar(t);
  await f.db
    .getQueryInterface()
    .removeColumn(f.ERP.Venda.getTableName(), "estoqueProcessado");
  const p = await f.call(1, "planos", "POST", f.body(1));
  assert.equal(p.status, 201);
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } }),
    b = {
      chave: require("node:crypto").randomUUID(),
      planoId: p.body.id,
      clienteId: pet.cliente_id,
      petId: pet.id,
      inicio: f.hoje,
      formaPagamento: "Pix",
      pago: false,
      recorrencia: { tipo: "nenhuma" },
    };
  const r = await f.call(1, "contratos", "POST", b);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const again = await f.call(1, "contratos", "POST", b);
  assert.equal(again.status, 201);
  assert.equal(again.body.id, r.body.id);
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 1);
  assert.equal(
    await f.s.ERP.ContaReceber.count({ where: { empresa_id: 1 } }),
    1,
  );
  for (const endpoint of [
    "contratos",
    "contratos/" + r.body.id,
    "visao-geral",
    "analise",
  ])
    assert.equal((await f.call(1, endpoint)).status, 200, endpoint);
  let detalhe = await f.call(1, "contratos/" + r.body.id);
  const receber = await f.call(
    1,
    "contratos/" + r.body.id + "/receber",
    "POST",
    {
      chave: require("node:crypto").randomUUID(),
      receberId: detalhe.body.recebiveis[0].id,
      valor: 100,
      formaPagamento: "Pix",
    },
  );
  assert.equal(receber.status, 200, JSON.stringify(receber.body));
  detalhe = await f.call(1, "contratos/" + r.body.id);
  assert.equal(detalhe.body.financeiro.pago, 100);
  assert.equal(detalhe.body.financeiro.pendente, 160);
  const inicio = new Date(r.body.fim + "T12:00:00Z");
  inicio.setUTCDate(inicio.getUTCDate() + 1);
  const renewed = await f.call(
    1,
    "contratos/" + r.body.id + "/renovar",
    "POST",
    {
      ...b,
      chave: require("node:crypto").randomUUID(),
      inicio: inicio.toISOString().slice(0, 10),
    },
  );
  assert.equal(renewed.status, 201, JSON.stringify(renewed.body));
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 2);
  assert.equal((await f.call(2, "contratos/" + r.body.id)).status, 404);
});

test("contratação paga com agenda e consumo funciona sem a marca de estoque e não altera produtos", async (t) => {
  const f = await preparar(t),
    qi = f.db.getQueryInterface(),
    table = f.ERP.Venda.getTableName();
  await qi.removeColumn(table, "estoqueProcessado");
  const produto = await f.ERP.Produto.findOne({ where: { id: "produto-1" } }),
    antes = Number(produto.estoqueAtual);
  const { c } = await f.contratar(1, { pago: true });
  const detalhe = await f.call(1, "contratos/" + c.id);
  assert.equal(detalhe.status, 200);
  assert.equal(detalhe.body.financeiro.pago, 260);
  assert.equal(detalhe.body.financeiro.pendente, 0);
  const links = await f.s.m.Vinculo.findAll({ where: { contrato_id: c.id } });
  assert.equal(links.length, 4);
  const ag = await f.ERP.Agendamento.findOne({
    where: { id: links[0].agendamento_id },
  });
  assert.equal(
    (await f.call(1, "agendamentos/" + ag.id + "/checkin", "POST", {})).status,
    200,
  );
  const out = await f.call(1, "agendamentos/" + ag.id + "/checkout", "POST", {
    executados: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 1);
  assert.equal(
    (await f.call(1, "contratos/" + c.id)).body.dados.itens[0].consumida,
    1,
  );
  await produto.reload();
  assert.equal(Number(produto.estoqueAtual), antes);
  assert.equal((await qi.describeTable(table)).estoqueProcessado, undefined);
});

test("banco atualizado mantém estoqueProcessado=true na venda do pacote", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(1, { pago: true });
  const venda = await f.ERP.Venda.findOne({
    where: { id: c.venda_id, empresa_id: 1 },
  });
  assert.equal(venda.estoqueProcessado, true);
  assert.equal(Number(venda.totalPago), 260);
});
