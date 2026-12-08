const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { ambiente, xml } = require("./fixture.cjs");
test("registro de produção disponibiliza histórico e permite finalizar XML retomado com produtos novos e já vinculados", async (t) => {
  const f = await ambiente(t),
    { registroProducao } = require("./fixture.cjs");
  assert.equal(registroProducao(f).HistoricoEstoque, f.ERP.HistoricoEstoque);
  const r = await f.importar(xml({ itens: 4 }));
  assert.equal(r.status, 201);
  const id = r.data.id;
  const p = await f.ERP.Produto.findByPk("produto-1"),
    antes = Number(p.estoqueAtual);
  const itens = [
    {
      id: 1796742732034,
      codigo: "P1",
      descricao: "Produto já vinculado",
      matchedId: p.id,
      produtoId: p.id,
      quantidade: 1,
      fator: 1,
      entEstoque: 1,
      unitario: 115.5,
    },
    ...[118.3, 146.94, 184.9].map((unitario, i) => ({
      id: 1796742732034,
      codigo: "P" + (i + 2),
      descricao: "Produto novo " + i,
      quantidade: i === 2 ? 6 : 1,
      fator: 1,
      entEstoque: i === 2 ? 6 : 1,
      unitario,
      ncm: "23099010",
    })),
  ];
  assert.equal(
    (
      await f.call("/manual/" + id, {
        method: "PUT",
        body: { itens, situacao: "pendente" },
      })
    ).status,
    200,
  );
  const reopened = await f.call("/manual/" + id);
  assert.equal(reopened.data.itens.length, 4);
  const done = await f.call("/manual/" + id, {
    method: "PUT",
    body: { ...reopened.data, situacao: "concluido" },
  });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.estoqueProcessado, true);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 4);
  assert.equal(
    Number((await f.ERP.Produto.findByPk(p.id)).estoqueAtual),
    antes + 1,
  );
  for (let i = 0; i < 4; i++) {
    const item = done.data.itens[i],
      prod = await f.ERP.Produto.findByPk(item.produtoId);
    assert.equal(Number(prod.custoBase), itens[i].unitario);
    assert.equal(
      Number(prod.estoqueAtual),
      i === 0 ? antes + 1 : itens[i].quantidade,
    );
    assert.equal(prod.empresa_id, 1);
  }
  const docs = await f.call("/" + id + "/documento");
  assert.equal(docs.data.disponivel, true);
  assert.deepEqual((await f.call("/" + id + "/xml")).bytes, xml({ itens: 4 }));
  assert.equal((await f.call("/" + id + "/danfe")).status, 200);
  const repeat = await f.call("/manual/" + id, {
    method: "PUT",
    body: { ...done.data, situacao: "concluido" },
  });
  assert.equal(repeat.status, 200);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 4);
  assert.equal(
    (
      await f.call("/manual/" + id, {
        method: "PUT",
        empresa: 2,
        body: { itens, situacao: "concluido" },
      })
    ).status,
    404,
  );
});
test("falha de histórico desfaz produtos e estoque; retomada posterior conclui uma única vez", async (t) => {
  const f = await ambiente(t),
    r = await f.importar(xml()),
    id = r.data.id,
    antes = await f.ERP.Produto.count();
  f.ERP.HistoricoEstoque.addHook("beforeCreate", "falha", () => {
    throw Error("Falha simulada de histórico");
  });
  const failed = await f.call("/manual/" + id, {
    method: "PUT",
    body: { situacao: "concluido" },
  });
  assert.equal(failed.status, 500);
  assert.equal(await f.ERP.Produto.count(), antes);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
  assert.equal((await f.ERP.Entrada.findByPk(id)).situacao, "pendente");
  f.ERP.HistoricoEstoque.removeHook("beforeCreate", "falha");
  assert.equal(
    (
      await f.call("/manual/" + id, {
        method: "PUT",
        body: { situacao: "concluido" },
      })
    ).status,
    200,
  );
  assert.equal(await f.ERP.Produto.count(), antes + 2);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 2);
});
