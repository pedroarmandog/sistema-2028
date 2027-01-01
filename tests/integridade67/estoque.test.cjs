const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
for (const [label, patch] of [
  ["nome", { nome: "Nome atualizado" }],
  ["preço", { preco: 150 }],
  ["comissão", { perfilComissao: "PRODUTOS" }],
  ["dados fiscais", { ncm: "12345678" }],
  ["imagem", { imagem: "imagem-teste.png" }],
])
  test(
    "cadastro: " + label + " preserva 50 unidades mesmo enviando zero",
    async (t) => {
      const f = await fixture(t),
        p = await f.product();
      const r = await f.call("/api/itens/" + p.id, "PUT", {
        ...patch,
        estoqueAtual: 0,
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await p.reload();
      assert.equal(Number(p.estoqueAtual), 50);
      assert.equal(await f.m.HistoricoEstoque.count(), 0);
    },
  );
for (const value of [null, "", 0, 7, 999])
  test(
    "cadastro ignora saldo malicioso/obsoleto " + JSON.stringify(value),
    async (t) => {
      const f = await fixture(t),
        p = await f.product();
      const r = await f.call("/api/itens/p", "PUT", {
        nome: "Outro",
        estoqueAtual: value,
      });
      assert.equal(r.status, 200);
      assert.equal(Number((await p.reload()).estoqueAtual), 50);
    },
  );
test("venda de 2 resulta em 48, registra histórico e estorno recompõe 50 uma vez", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      itens: [{ produto: { id: p.id }, quantidade: 2, valorUnitario: 100 }],
    },
    1,
  );
  assert.equal(Number((await p.reload()).estoqueAtual), 48);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
  await f.stock.excluirVenda(v.id, 1);
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
  assert.equal(await f.m.HistoricoEstoque.count(), 2);
});
test("entrada de 10 resulta em 60, sem duplicar no salvamento repetido", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  const r = await f.call("/api/entrada/manual", "POST", {
    situacao: "finalizado",
    itens: [{ produtoId: p.id, quantidade: 10 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(Number((await p.reload()).estoqueAtual), 60);
  await f.call("/api/entrada/manual/" + r.body.id, "PUT", {
    situacao: "finalizado",
    itens: [{ produtoId: p.id, quantidade: 10 }],
  });
  assert.equal(Number((await p.reload()).estoqueAtual), 60);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
});
test("ajuste explícito para zero é legítimo; vazio, null e ajuste concorrente são rejeitados", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  for (const x of [null, "", undefined]) {
    const r = await f.call("/api/itens/p/estoque", "PUT", {
      operacao: "definir",
      novoEstoque: x,
      estoqueEsperado: 50,
      confirmar: true,
    });
    assert.equal(r.status, 400);
  }
  let r = await f.call("/api/itens/p/estoque", "PUT", {
    operacao: "definir",
    novoEstoque: 0,
    estoqueEsperado: 49,
    confirmar: true,
  });
  assert.equal(r.status, 409);
  r = await f.call("/api/itens/p/estoque", "PUT", {
    operacao: "definir",
    novoEstoque: 0,
    estoqueEsperado: 50,
    confirmar: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(Number((await p.reload()).estoqueAtual), 0);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
});
test("venda ocorre enquanto edição espera: salvar cadastro não repõe saldo obsoleto", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  let arrived, release;
  const wait = new Promise((r) => (arrived = r)),
    gate = new Promise((r) => (release = r));
  f.imageGate(async () => {
    arrived();
    await gate;
  });
  const edit = f.call("/api/itens/p", "PUT", {
    nome: "Editado",
    imagem: "img.png",
    estoqueAtual: 50,
  });
  await wait;
  await f.stock.gravarVenda(
    { status: "pago", itens: [{ produto: { id: p.id }, quantidade: 2 }] },
    1,
  );
  release();
  const r = await edit;
  assert.equal(r.status, 200);
  assert.equal(Number(r.body.estoqueAtual), 48);
  assert.equal(Number((await p.reload()).estoqueAtual), 48);
});
test("instância antiga não perde uma movimentação intermediária; falha no histórico reverte saldo", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  await f.stock.gravarVenda(
    { status: "pago", itens: [{ produto: { id: p.id }, quantidade: 2 }] },
    1,
  );
  await f.db.transaction((transaction) =>
    f.stock.mover(p, 10, { transaction, operacao: "Entrada" }),
  );
  assert.equal(Number((await p.reload()).estoqueAtual), 58);
  const old = f.m.HistoricoEstoque.create;
  f.m.HistoricoEstoque.create = async () => {
    throw Error("Falha simulada");
  };
  await assert.rejects(
    f.db.transaction((transaction) =>
      f.stock.mover(p, -1, { transaction, operacao: "Saída" }),
    ),
  );
  f.m.HistoricoEstoque.create = old;
  assert.equal(Number((await p.reload()).estoqueAtual), 58);
});
test("estoque, cadastro e histórico permanecem isolados por empresa", async (t) => {
  const f = await fixture(t),
    p = await f.product("b", 2);
  assert.equal(
    (await f.call("/api/itens/b", "PUT", { estoqueAtual: 0, nome: "Invadido" }))
      .status,
    404,
  );
  assert.equal(
    (
      await f.call("/api/itens/b/estoque", "PUT", {
        operacao: "adicionar",
        quantidade: 1,
      })
    ).status,
    404,
  );
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
});

test("cadastro sem campo de saldo e importação cadastral preservam 50; criação inicial fica auditada", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  assert.equal(
    (await f.call("/api/itens/p", "PUT", { nome: "Sem saldo no payload" }))
      .status,
    200,
  );
  const imp = await f.call("/api/itens/import", "POST", [
    { id: "p", nome: "Importado", estoqueAtual: 0 },
  ]);
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 1);
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
  const criado = await f.call("/api/itens", "POST", {
    id: "novo",
    nome: "Novo produto",
    tipo: "produto",
    estoqueAtual: 10,
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.body));
  assert.equal(Number(criado.body.estoqueAtual), 10);
  assert.equal(
    await f.m.HistoricoEstoque.count({ where: { operacao: "Saldo inicial" } }),
    1,
  );
});

test("nomes de produto duplicados exigem seleção por ID, sem movimentar o item errado", async (t) => {
  const f = await fixture(t);
  await f.product("a");
  await f.product("b");
  await assert.rejects(
    f.stock.gravarVenda(
      { status: "pago", itens: [{ nome: "Produto teste", quantidade: 2 }] },
      1,
    ),
    /ID/,
  );
  assert.ok(
    (await f.m.Produto.findAll()).every((x) => Number(x.estoqueAtual) === 50),
  );
  assert.equal(await f.m.HistoricoEstoque.count(), 0);
});

test("rota legada de entrada com barra final usa movimentação transacional, sem duplicar", async (t) => {
  const f = await fixture(t),
    p = await f.product();
  const r = await f.call("/api/entrada-legada/manual/", "POST", {
    situacao: "finalizado",
    itens: [{ produtoId: p.id, quantidade: 10 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(Number((await p.reload()).estoqueAtual), 60);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
  const repetido = await f.call(
    "/api/entrada-legada/manual/" + r.body.id + "/",
    "PUT",
    { situacao: "finalizado", itens: [{ produtoId: p.id, quantidade: 10 }] },
  );
  assert.equal(repetido.status, 200);
  assert.equal(Number((await p.reload()).estoqueAtual), 60);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
});
