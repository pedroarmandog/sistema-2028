const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { fixture, load } = require("./fixture.cjs");
const E = require("../../backend/services/comissoes/estrutura");
async function seed(f) {
  const perfil = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTOS",
    tipo: "produto",
  });
  const vendedor = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTO",
    tipo: "vendedor",
  });
  await f.m.Profissional.create({
    id: 10,
    nome: "Gustavo teste",
    codigo: "P10",
    empresa_id: 1,
    perfilComissao: vendedor.id,
  });
  await f.m.Comissao.create({
    empresa_id: 1,
    perfilProduto: "PRODUTOS",
    perfilVendedor: "PRODUTO",
    percentual: 5,
  });
  return {
    perfil,
    p: await f.product("p", 1, { perfilComissao: "PRODUTOS", preco: 100 }),
  };
}
const denial = () =>
  Object.assign(
    new Error("SQL e senha DB_SECRET_SENTINEL não devem aparecer na API"),
    { original: { code: "ER_TABLEACCESS_DENIED_ERROR", errno: 1142 } },
  );
test("produção sem sync global e tabela nova ausente: por-perfil cria somente a estrutura necessária e retorna o profissional real", async (t) => {
  const f = await fixture(t);
  await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  t.mock.method(f.db, "sync", () => {
    throw Error("sync global proibido");
  });
  const sync = f.m.RegraComissaoProfissional.sync.bind(
    f.m.RegraComissaoProfissional,
  );
  let calls = 0;
  t.mock.method(f.m.RegraComissaoProfissional, "sync", async (options) => {
    calls++;
    assert.equal(options.force, false);
    assert.equal(options.alter, false);
    assert.equal(options.transaction, undefined);
    return sync(options);
  });
  const r = await f.call("/api/comissoes/por-perfil?perfil=PRODUTOS");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body[0].profissionalNome, "Gustavo teste");
  assert.equal(r.body[0].profissionalId, 10);
  assert.equal(r.body[0].percentual, 5);
  assert.equal(calls, 1);
  assert.equal(Number((await f.m.Produto.findByPk("p")).estoqueAtual), 50);
  assert.equal(await f.m.HistoricoEstoque.count(), 0);
  assert.equal(await f.m.Comissao.count(), 1);
});
test("requisições simultâneas compartilham uma única preparação", async (t) => {
  const f = await fixture(t);
  await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  const sync = f.m.RegraComissaoProfissional.sync.bind(
    f.m.RegraComissaoProfissional,
  );
  let calls = 0;
  t.mock.method(f.m.RegraComissaoProfissional, "sync", async (options) => {
    calls++;
    return sync(options);
  });
  const r = await Promise.all(Array.from({ length: 8 }, () => f.c.preparar()));
  assert.equal(r.length, 8);
  assert.equal(calls, 1);
  await f.c.preparar();
  assert.equal(calls, 1);
});
test("listagem de comissões também prepara a tabela quando é a primeira rota acessada", async (t) => {
  const f = await fixture(t);
  await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  const r = await f.call("/api/comissoes");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.length, 1);
});
test("primeiro vínculo por ID prepara fora da transação e salva sem perder regras legadas", async (t) => {
  const f = await fixture(t),
    { perfil } = await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  const r = await f.call(
    "/api/comissoes/perfil/" + perfil.id + "/profissionais",
    "PUT",
    { regras: [{ profissionalId: 10, percentual: 7 }] },
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.regras[0].percentual, 7);
  assert.equal(await f.m.RegraComissaoProfissional.count(), 1);
  assert.equal(await f.m.Comissao.count(), 1);
  assert.equal(
    (
      await f.call(
        "/api/comissoes/por-perfil?perfil=PRODUTOS",
        "GET",
        undefined,
        2,
      )
    ).body.length,
    0,
  );
});
test("venda inicial prepara antes da transação, registra comissão e preserva movimentação correta de estoque", async (t) => {
  const f = await fixture(t),
    { p } = await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  const transaction = f.db.transaction.bind(f.db);
  let inTx = false;
  t.mock.method(f.db, "transaction", async (fn) =>
    transaction(async (tx) => {
      inTx = true;
      try {
        return await fn(tx);
      } finally {
        inTx = false;
      }
    }),
  );
  const sync = f.m.RegraComissaoProfissional.sync.bind(
    f.m.RegraComissaoProfissional,
  );
  t.mock.method(f.m.RegraComissaoProfissional, "sync", async (options) => {
    assert.equal(inTx, false, "DDL não pode executar dentro da venda");
    return sync(options);
  });
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      profissionalId: 10,
      itens: [{ produto: { id: p.id }, quantidade: 1, valorUnitario: 100 }],
    },
    1,
  );
  assert.equal(v.itens[0].comissaoSnapshot.profissionalId, 10);
  assert.equal(v.itens[0].comissaoSnapshot.valorCentavos, 500);
  assert.equal(Number((await p.reload()).estoqueAtual), 49);
  assert.equal(await f.m.HistoricoEstoque.count(), 1);
});
test("sem permissão de criar tabela retorna 503 explícito, não lista vazia, e não expõe SQL ou senha", async (t) => {
  const f = await fixture(t);
  await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  t.mock.method(f.m.RegraComissaoProfissional, "sync", async () => {
    throw denial();
  });
  const logs = [];
  t.mock.method(console, "error", (...x) => logs.push(JSON.stringify(x)));
  const r = await f.call("/api/comissoes/por-perfil?perfil=PRODUTOS");
  assert.equal(r.status, 503);
  assert.equal(r.body.code, E.CODIGO);
  assert.ok(!JSON.stringify(r.body).includes("DB_SECRET_SENTINEL"));
  assert.ok(logs.some((x) => x.includes("ER_TABLEACCESS_DENIED_ERROR")));
  assert.ok(!logs.join("").includes("DB_SECRET_SENTINEL"));
  assert.equal((await f.call("/api/comissoes")).status, 503);
  assert.equal(await f.m.Comissao.count(), 1);
});
test("falha de preparação pode ser repetida após a permissão ser corrigida", async (t) => {
  const f = await fixture(t);
  await f.m.RegraComissaoProfissional.drop();
  const original = f.m.RegraComissaoProfissional.sync.bind(
    f.m.RegraComissaoProfissional,
  );
  let fail = true;
  t.mock.method(console, "error", () => {});
  t.mock.method(f.m.RegraComissaoProfissional, "sync", (options) => {
    if (fail) throw denial();
    return original(options);
  });
  await assert.rejects(f.c.preparar(), (e) => e.status === 503);
  fail = false;
  await f.c.preparar();
  assert.equal(await f.m.RegraComissaoProfissional.count(), 0);
});
test("sem estrutura, uma venda falha antes de alterar saldo, histórico ou gravar a venda", async (t) => {
  const f = await fixture(t),
    { p } = await seed(f);
  await f.m.RegraComissaoProfissional.drop();
  t.mock.method(console, "error", () => {});
  t.mock.method(f.m.RegraComissaoProfissional, "sync", async () => {
    throw denial();
  });
  await assert.rejects(
    f.stock.gravarVenda(
      {
        status: "pago",
        profissionalId: 10,
        itens: [{ produto: { id: p.id }, quantidade: 2, valorUnitario: 100 }],
      },
      1,
    ),
    (e) => e.status === 503,
  );
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
  assert.equal(await f.m.HistoricoEstoque.count(), 0);
  assert.equal(await f.m.Venda.count(), 0);
});
test("chamada já transacional não executa DDL nem confirma parcialmente a transação", async (t) => {
  const f = await fixture(t);
  await f.m.RegraComissaoProfissional.drop();
  t.mock.method(f.m.RegraComissaoProfissional, "sync", () => {
    throw Error("não executar DDL");
  });
  await assert.rejects(
    f.db.transaction((transaction) =>
      E.preparar(f.m.RegraComissaoProfissional, { transaction }),
    ),
    (e) => e.status === 503,
  );
});
test("preparação idempotente preserva vínculos existentes e valores históricos", async (t) => {
  const f = await fixture(t),
    { perfil, p } = await seed(f);
  await f.m.RegraComissaoProfissional.create({
    empresa_id: 1,
    perfilProdutoId: perfil.id,
    profissionalId: 10,
    percentual: 8,
    ativo: true,
  });
  const antiga = await f.m.Venda.create({
    empresa_id: 1,
    status: "pago",
    data: new Date(),
    estoqueProcessado: true,
    itens: [
      {
        produto: { id: p.id },
        quantidade: 1,
        comissaoSnapshot: {
          versao: 1,
          empresaId: 1,
          profissionalId: 10,
          percentual: 5,
          valorCentavos: 500,
        },
      },
    ],
  });
  const before = JSON.stringify(antiga.itens);
  await f.c.preparar();
  await f.c.preparar();
  const r = await f.call("/api/comissoes/por-perfil?perfil=PRODUTOS");
  assert.equal(r.body[0].percentual, 8);
  assert.equal(await f.m.RegraComissaoProfissional.count(), 1);
  assert.equal(JSON.stringify((await antiga.reload()).itens), before);
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
});
