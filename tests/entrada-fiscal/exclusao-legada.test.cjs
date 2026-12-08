const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { ambiente } = require("./fixture.cjs");
async function antiga(f, body = {}) {
  return f.ERP.Entrada.create({
    empresa_id: 1,
    numero: "M-1795741292200",
    fornecedor: "Fornecedor fictício",
    situacao: "concluido",
    valorTotal: 2000,
    itens: [],
    ...body,
  });
}
test("entrada antiga da imagem sem itens pode ser excluída; saldo e produtos permanecem iguais", async (t) => {
  const f = await ambiente(t),
    row = await antiga(f),
    antes = JSON.stringify(await f.ERP.Produto.findAll());
  const r = await f.call("/manual/" + row.id, { method: "DELETE" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.success, true);
  assert.equal(r.data.estoquePreservado, true);
  assert.match(r.data.mensagem, /estoque atual foi mantido/);
  assert.equal(await f.ERP.Entrada.findByPk(row.id), null);
  assert.equal(JSON.stringify(await f.ERP.Produto.findAll()), antes);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
});
test("legada com itens não presume quantidades/associações nem estorna estoque de qualquer empresa", async (t) => {
  const f = await ambiente(t),
    row = await antiga(f, {
      itens: [
        { produtoId: "produto-1", quantidade: 100 },
        { produtoId: "produto-2", entEstoque: 999 },
      ],
    }),
    antes = JSON.stringify(await f.ERP.Produto.findAll());
  const r = await f.call("/manual/" + row.id, { method: "DELETE" });
  assert.equal(r.status, 200);
  assert.equal(r.data.estoquePreservado, true);
  assert.equal(JSON.stringify(await f.ERP.Produto.findAll()), antes);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
});
test("SaaS: ID de outra empresa e DELETE sem autenticação não excluem notas nem alteram saldos", async (t) => {
  const f = await ambiente(t),
    a = await antiga(f),
    b = await antiga(f, { empresa_id: 2, numero: "outra" });
  assert.equal(
    (await f.call("/manual/" + a.id, { method: "DELETE", empresa: 2 })).status,
    404,
  );
  assert.ok(await f.ERP.Entrada.findByPk(a.id));
  assert.equal(
    (await f.call("/manual/" + b.id, { method: "DELETE" })).status,
    404,
  );
  assert.ok(await f.ERP.Entrada.findByPk(b.id));
  assert.equal(
    (await f.call("/manual/" + a.id, { method: "DELETE", empresa: null }))
      .status,
    401,
  );
  assert.equal(
    (await f.call("/manual/" + b.id, { method: "DELETE", empresa: 2 })).status,
    200,
  );
  assert.ok(await f.ERP.Entrada.findByPk(a.id));
  assert.equal(
    (await f.call("/manual/" + a.id, { method: "DELETE" })).status,
    200,
  );
});
test("entrada rastreada continua estornando estoque e mantém registro caso o estorno fique sem saldo", async (t) => {
  const f = await ambiente(t),
    produto = await f.ERP.Produto.findByPk("produto-1");
  const r = await f.call("/manual", {
    method: "POST",
    body: {
      numero: "nova",
      situacao: "concluido",
      itens: [
        {
          produtoId: produto.id,
          quantidade: 2,
          fator: 1,
          entEstoque: 2,
          unitario: 10,
        },
      ],
    },
  });
  assert.equal(r.status, 201);
  await produto.reload();
  assert.equal(Number(produto.estoqueAtual), 17);
  const del = await f.call("/manual/" + r.data.id, { method: "DELETE" });
  assert.equal(del.status, 200);
  assert.equal(del.data.estoquePreservado, false);
  await produto.reload();
  assert.equal(Number(produto.estoqueAtual), 15);
  const bloqueada = await antiga(f, {
    estoqueProcessado: true,
    itens: [{ produtoId: produto.id, quantidade: 16, entEstoque: 16 }],
  });
  const fail = await f.call("/manual/" + bloqueada.id, { method: "DELETE" });
  assert.equal(fail.status, 409);
  assert.match(fail.data.error, /Estoque insuficiente/);
  assert.ok(await f.ERP.Entrada.findByPk(bloqueada.id));
  await produto.reload();
  assert.equal(Number(produto.estoqueAtual), 15);
});
test("entrada rastreada não permite estornar produto de outra empresa; rascunho exclui sem movimentar estoque", async (t) => {
  const f = await ambiente(t),
    r = await antiga(f, {
      estoqueProcessado: true,
      itens: [{ produtoId: "produto-2", entEstoque: 1 }],
    });
  assert.equal(
    (await f.call("/manual/" + r.id, { method: "DELETE" })).status,
    404,
  );
  assert.ok(await f.ERP.Entrada.findByPk(r.id));
  assert.equal(
    Number((await f.ERP.Produto.findByPk("produto-2")).estoqueAtual),
    15,
  );
  const draft = await antiga(f, { situacao: "pendente" });
  assert.equal(
    (await f.call("/manual/" + draft.id, { method: "DELETE" })).status,
    200,
  );
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
});
