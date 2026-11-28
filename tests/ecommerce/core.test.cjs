"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");
test("pedido KG: preço autoritativo, reserva sem baixa, confirmação idempotente, recebimento parcial e integral", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const r = await s.loja(1),
    b = body();
  b.itens[0].preco = 0.01;
  b.total = 0.01;
  const out = await s.pedido(r, b);
  assert.equal(out.pedido.total, 4.98);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 15);
  assert.equal(await s.reservado(1, "kg"), 0.25);
  const repeat = await s.pedido(r, b);
  assert.equal(repeat.pedido.id, out.pedido.id);
  assert.equal(repeat.token, out.token);
  assert.equal(await m.Pedido.count(), 1);
  await assert.rejects(
    s.pedido(r, { ...body(0.5), chave: b.chave }),
    /outros dados/,
  );
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 14.75);
  assert.equal(await ERP.Venda.count(), 1);
  assert.equal(await ERP.ContaReceber.count(), 1);
  let p = await m.Pedido.findByPk(out.pedido.id);
  const fin = require("../../backend/ecommerce/financeiro");
  await fin.receber(s, 1, p.receber_id, { valorRecebido: 2 }, 1);
  p = await m.Pedido.findByPk(p.id);
  assert.equal(p.pagamento, "parcial");
  assert.equal(Number((await ERP.Venda.findByPk(p.venda_id)).totalPago), 2);
  await s.mudarPedido(1, p.id, { acao: "pagamento" }, 1);
  assert.equal((await m.Pedido.findByPk(p.id)).pagamento, "pago");
  await assert.rejects(
    s.mudarPedido(1, p.id, { acao: "cancelar" }, 1),
    /devolução/,
  );
});
test("cancelamento estorna uma vez e não transfere dados entre empresas", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const out = await s.pedido(await s.loja(1), body(1.5));
  await assert.rejects(
    s.mudarPedido(2, out.pedido.id, { acao: "confirmar" }, 2),
    /encontrado/,
  );
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 13.5);
  await s.mudarPedido(1, out.pedido.id, { acao: "cancelar" }, 1);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 15);
  await assert.rejects(
    s.mudarPedido(1, out.pedido.id, { acao: "cancelar" }, 1),
    /encerrado/,
  );
  assert.equal((await ERP.Venda.findOne()).status, "cancelado");
  assert.equal((await ERP.ContaReceber.findOne()).status, "cancelado");
  assert.deepEqual((await s.catalogo(await s.loja(2))).produtos, []);
  await assert.rejects(
    s.publicarProduto(1, "outro", { ativo: true }, 1),
    /nesta empresa/,
  );
});
test("estoque reservado bloqueia PDV, reserva expira e UN não admite fração", async (t) => {
  const { s, ERP, db, body, clock } = await fixture(t);
  await s.pedido(await s.loja(1), body(14.5));
  const stock = require("../../backend/services/estoqueFracionado").criar(ERP);
  await assert.rejects(
    db.transaction(async (transaction) =>
      stock.mover(await stock.produto("kg", 1, transaction), -1, {
        transaction,
        operacao: "Venda",
      }),
    ),
    /reservada/,
  );
  await assert.rejects(
    s.pedido(await s.loja(1), {
      ...body(),
      chave: "outro_pedido_123456",
      itens: [{ id: "un", quantidade: 0.5 }],
    }),
    /inteira/,
  );
  clock(new Date("2026-11-28T13:00:00Z"));
  assert.equal(await s.reservado(1, "kg"), 0);
  await db.transaction(async (transaction) =>
    stock.mover(await stock.produto("kg", 1, transaction), -1, {
      transaction,
      operacao: "Venda",
    }),
  );
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 14);
  const orders = await s.listarPedidos(1);
  assert.equal(orders[0].estado, "expirado");
});
test("concorrência lógica não vende acima do saldo; falha desfaz reserva e documentos", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const loja = await s.loja(1);
  const out = await Promise.allSettled([
    s.pedido(loja, body(10, "pedido_um_123456789")),
    s.pedido(loja, body(10, "pedido_dois_123456789")),
  ]);
  assert.equal(out.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await m.Pedido.count(), 1);
  assert.equal(await m.Reserva.count(), 1);
  const p = await m.Pedido.findOne();
  const original = ERP.ContaReceber.create;
  ERP.ContaReceber.create = async () => {
    throw Error("Falha de banco");
  };
  await assert.rejects(
    s.mudarPedido(1, p.id, { acao: "confirmar" }, 1),
    /Falha/,
  );
  ERP.ContaReceber.create = original;
  assert.equal(await ERP.Venda.count(), 0);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 15);
  assert.equal((await m.Pedido.findByPk(p.id)).estado, "aguardando");
  assert.equal((await m.Reserva.findOne()).ativa, true);
});
test("cupom: elegibilidade, limite, primeira compra e total de entrega no servidor", async (t) => {
  const { s, m, body } = await fixture(t);
  const conta = await m.Conta.create({
    id: "conta",
    empresa_id: 1,
    email: "a@teste.com",
    nome: "Teste",
    senha: "hash",
  });
  await s.cupom(
    1,
    {
      codigo: "PRIMEIRA",
      dados: {
        tipo: "percentual",
        valor: 10,
        minimo: 1,
        limite: 1,
        por_cliente: 1,
        primeira: true,
      },
    },
    1,
  );
  const b = {
    ...body(1),
    cupom: "PRIMEIRA",
    modalidade: "entrega",
    forma: "entrega",
    cliente: {
      nome: "Teste",
      telefone: "31999999999",
      cep: "30110000",
      endereco: "Rua teste 123",
    },
  };
  const out = await s.pedido(await s.loja(1), b, conta);
  assert.equal(out.pedido.total, 22.91);
  assert.equal(out.pedido.desconto, 1.99);
  await assert.rejects(
    s.pedido(await s.loja(1), { ...b, chave: "pedido_dois_123456" }, conta),
    /Limite/,
  );
  await assert.rejects(s.calcular(await s.loja(1), b), /Entre na sua conta/);
});
test("contratos e rascunhos: modelo só no Admin, nome/preço ERP dinâmicos, publicação explícita", async (t) => {
  const { s, ERP } = await fixture(t);
  let r = await s.loja(1);
  const cfg = {
    ...r.rascunho,
    nome: "Outra identidade",
    modelo: "institucional",
  };
  await s.guardar(1, { versao: r.versao, dados: cfg }, 1);
  r = await s.loja(1);
  assert.equal(r.modelo, "loja");
  assert.equal(r.publicado.nome, "Loja 1");
  assert.equal(r.rascunho.nome, "Outra identidade");
  await assert.rejects(
    s.guardar(1, { versao: 0, dados: cfg }, 1),
    /Outra edição/,
  );
  await ERP.Produto.update({ preco: 22 }, { where: { id: "kg" } });
  const p = (await s.catalogo(r)).produtos.find((p) => p.id === "kg");
  assert.equal(p.preco, 22);
  assert.equal(Object.hasOwn(p, "custoBase"), false);
  await s.contratar(1, { modelo: "institucional" }, 1);
  await assert.rejects(
    s.pedido(await s.loja(1), { chave: "pedido_teste_123456", itens: [] }),
    /solicitação/,
  );
});
test("domínio: exige propriedade TXT e TLS real, não aceita endereços privados ou protocolo", async (t) => {
  const { s } = await fixture(t);
  const D = require("../../backend/ecommerce/dominios");
  assert.throws(() => D.host("https://loja.com.br"));
  assert.equal(D.publico("127.0.0.1"), false);
  assert.equal(D.publico("10.0.0.1"), false);
  assert.equal(D.publico("::ffff:127.0.0.1"), false);
  const service = D.criar(s, {
    resolver: async () => [["invalido"]],
    lookup: async () => [{ address: "8.8.8.8" }],
    tlsCheck: async () => true,
    rotaCheck: async () => true,
  });
  const d = await service.adicionar(
    1,
    { host: "loja.exemplo.com.br", principal: true },
    1,
  );
  const invalid = await service.verificar(1, d.id, 1);
  assert.equal(invalid.verificado, false);
  assert.equal(invalid.https, false);
  const real = D.criar(s, {
    resolver: async () => [[d.txt.valor]],
    lookup: async () => [{ address: "8.8.8.8" }],
    tlsCheck: async () => true,
    rotaCheck: async () => true,
  });
  assert.equal((await real.verificar(1, d.id, 1)).https, true);
  await assert.rejects(
    service.adicionar(2, { host: d.host }, 2),
    /já cadastrado/,
  );
});
test("contas da loja: tenant, login, favoritos, recuperação e revogação de sessão", async (t) => {
  const { s } = await fixture(t);
  const auth = require("../../backend/ecommerce/contas").criar(s, { custo: 4 });
  const r = await auth.entrar(
    1,
    { nome: "Visitante", email: "loja@teste.com", senha: "minha-senha-123" },
    true,
  );
  assert.ok(await auth.sessao(1, r.token));
  assert.equal(await auth.sessao(2, r.token), null);
  await assert.rejects(
    auth.entrar(2, { email: "loja@teste.com", senha: "minha-senha-123" }),
    /incorretos/,
  );
  let c = await auth.sessao(1, r.token);
  await auth.salvar(c, {
    nome: "Visitante",
    favoritos: ["kg"],
    enderecos: [{ cep: "30110000", endereco: "Rua 1" }],
  });
  assert.equal((await auth.sessao(1, r.token)).dados.favoritos[0], "kg");
  await auth.sair(1, r.token);
  assert.equal(await auth.sessao(1, r.token), null);
});
test("devolução exige confirmação, mantém razão financeira e devolve estoque uma vez", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const out = await s.pedido(await s.loja(1), body(0.75));
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  await s.mudarPedido(1, out.pedido.id, { acao: "pagamento" }, 1);
  await assert.rejects(
    s.mudarPedido(1, out.pedido.id, { acao: "estornar" }, 1),
    /Confirme/,
  );
  await s.mudarPedido(
    1,
    out.pedido.id,
    { acao: "estornar", confirmarEstorno: true },
    1,
  );
  const p = await m.Pedido.findByPk(out.pedido.id);
  assert.equal(p.pagamento, "estornado");
  assert.equal(p.estado, "cancelado");
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 15);
  assert.equal(
    Number((await ERP.ContaReceber.findByPk(p.receber_id)).valorPago),
    0,
  );
  assert.equal(
    (await m.Evento.findOne({ where: { acao: "estornar" } })).dados.pagamento,
    "estornado",
  );
  await assert.rejects(
    s.mudarPedido(1, p.id, { acao: "estornar", confirmarEstorno: true }, 1),
    /encerrado/,
  );
});
test("demonstração não altera estoque nem cria recebíveis e vendas", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const loja = await s.loja(1);
  await loja.update({ demo: true });
  const out = await s.pedido(loja, body(2.75));
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  await s.mudarPedido(1, out.pedido.id, { acao: "pagamento" }, 1);
  assert.equal(await ERP.Venda.count(), 0);
  assert.equal(await ERP.ContaReceber.count(), 0);
  assert.equal(Number((await ERP.Produto.findByPk("kg")).estoqueAtual), 15);
  assert.equal((await m.Pedido.findByPk(out.pedido.id)).demo, true);
});
test("relatórios, conclusão e pesquisa refletem somente o período e a empresa corretos", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const out = await s.pedido(await s.loja(1), body(1));
  await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  await assert.rejects(
    s.mudarPedido(1, out.pedido.id, { acao: "concluir" }, 1),
    /recebimento/,
  );
  await s.mudarPedido(1, out.pedido.id, { acao: "pagamento" }, 1);
  await s.mudarPedido(
    1,
    out.pedido.id,
    { acao: "entrega", entrega: "entregue" },
    1,
  );
  await s.mudarPedido(1, out.pedido.id, { acao: "concluir" }, 1);
  await m.Pedido.update(
    { createdAt: s.agora() },
    { where: { id: out.pedido.id }, silent: true },
  );
  const rel = await require("../../backend/ecommerce/relatorios").relatorio(
    s,
    1,
    { inicio: "2026-11-01", fim: "2026-11-29" },
  );
  assert.equal(rel.concluidos, 1);
  assert.equal(rel.faturamento, 19.9);
  assert.equal(rel.mais_vendidos[0].quantidade, 1);
  assert.equal(
    (await s.listarPedidos(1, { busca: "Cliente Teste" })).length,
    1,
  );
  assert.equal((await s.listarPedidos(1, { busca: "ausente" })).length, 0);
  assert.equal(
    (
      await require("../../backend/ecommerce/relatorios").relatorio(s, 2, {
        inicio: "2026-11-01",
        fim: "2026-11-29",
      })
    ).pedidos,
    0,
  );
  assert.equal((await ERP.Venda.findOne()).itens[0].produto.custoBase, 10);
});
test("atualização fiscal continua permitida e alterações diretas da venda online são bloqueadas", async (t) => {
  const { s, ERP, body } = await fixture(t);
  const out = await s.pedido(await s.loja(1), body());
  const p = await s.mudarPedido(1, out.pedido.id, { acao: "confirmar" }, 1);
  let v = await ERP.Venda.findByPk(p.venda_id);
  await v.update({ status_fiscal: "pendente" });
  await ERP.Venda.update(
    { status_fiscal: "nao_aplicavel" },
    { where: { id: v.id } },
  );
  await assert.rejects(v.update({ totalPago: 99 }), /pelo pedido/);
  assert.equal(Number((await ERP.Venda.findByPk(v.id)).totalPago), 0);
});
test("catálogo tem consultas limitadas por página, ordenação global e busca atualizada pelo ERP", async (t) => {
  const { s, ERP, db } = await fixture(t);
  for (let i = 0; i < 30; i++) {
    const id = "extra-" + i;
    await ERP.Produto.create({
      id,
      empresa_id: 1,
      nome: "Extra " + i,
      preco: 100 - i,
      estoqueAtual: 3,
      tipo: "produto",
    });
    await s.publicarProduto(1, id, { ativo: true }, 1);
  }
  let count = 0;
  const old = db.query.bind(db);
  db.query = (...a) => {
    count++;
    return old(...a);
  };
  const data = await s.catalogo(await s.loja(1), { ordem: "preco", limit: 24 });
  assert.equal(data.produtos.length, 24);
  assert.ok(count < 10, "Consultas não crescem uma por produto");
  assert.equal(data.produtos[0].preco, 19.9);
  db.query = old;
  const p = await ERP.Produto.findByPk("kg");
  await p.update({ nome: "Ração Sênior" });
  assert.equal(
    (await s.catalogo(await s.loja(1), { busca: "racao senior" })).produtos[0]
      .id,
    "kg",
  );
});
test("cotação alterada exige nova revisão, sem persistir pedido ou reserva", async (t) => {
  const { s, ERP, m, body } = await fixture(t);
  const loja = await s.loja(1),
    b = body(),
    cotacao = await s.calcular(loja, b);
  await ERP.Produto.update({ preco: 25 }, { where: { id: "kg" } });
  await assert.rejects(
    s.pedido(loja, { ...b, cotacao_id: cotacao.cotacao_id }),
    /valores mudaram/,
  );
  assert.equal(await m.Pedido.count(), 0);
  assert.equal(await m.Reserva.count(), 0);
});
test("datas de promoção e períodos usam Brasília, e CEP formatado é aceito sem truncar", () => {
  const V = require("../../backend/ecommerce/validacao");
  assert.equal(V.date("2026-11-28T10:00"), "2026-11-28T13:00:00.000Z");
  assert.equal(V.limite("2026-11-28"), "2026-11-28T03:00:00.000Z");
  assert.equal(V.limite("2026-11-28", true), "2026-11-29T02:59:59.999Z");
  assert.throws(() => V.date("2026-02-30"));
  assert.equal(
    V.cliente({ nome: "Teste", telefone: "31000000000", cep: "30110-000" }).cep,
    "30110000",
  );
  assert.equal(
    V.config({ ceps: [{ inicio: "30110-000", fim: "30199-999", valor: 5 }] })
      .ceps[0].inicio,
    "30110000",
  );
});
test("publicação de imagens usa o armazenamento existente, conserva referências e rejeita outra empresa", async (t) => {
  const { s, ERP, m, db } = await fixture(t),
    bytes = new Map(),
    media = require("../../backend/services/midias").criarServico({
      db,
      store: {
        gravar: async (k, b) => bytes.set(k, Buffer.from(b)),
        ler: async (k) => bytes.get(k),
      },
    });
  const fs = require("node:fs");
  const img = await media.salvar(
    1,
    fs.readFileSync("frontend/ecommerce/assets/hero.webp"),
    "ecommerce",
    { publico: true },
  );
  const other = await media.salvar(
    2,
    fs.readFileSync("frontend/ecommerce/assets/brinquedos.webp"),
    "ecommerce",
    { publico: true },
  );
  const mod = require("../../backend/ecommerce/servico").criar({
    ERP,
    m,
    midias: () => media,
  });
  await mod.publicarProduto(1, "kg", { ativo: true, galeria: [img.url] }, 1);
  await assert.rejects(
    mod.publicarProduto(1, "kg", { ativo: true, galeria: [other.url] }, 1),
    /pertencer/,
  );
  assert.deepEqual(
    (await m.Publicacao.findOne({ where: { empresa_id: 1, produto_id: "kg" } }))
      .galeria,
    [img.url],
  );
  const restarted = require("../../backend/services/midias").criarServico({
    db,
    store: media.store,
  });
  assert.ok((await restarted.ler(1, img.url)).bytes.length > 0);
  assert.equal(await restarted.buscar(2, img.url), null);
});
test("preflight verifica a estrutura fracionada existente antes da migração", async (t) => {
  const { db } = await fixture(t),
    preflight = require("../../backend/ecommerce/preflight");
  assert.equal((await preflight.verificar(db)).ok, true);
  const q = db.getQueryInterface(),
    describe = q.describeTable.bind(q);
  q.describeTable = async (table) => {
    const schema = await describe(table);
    if (table === "itens") schema.estoqueAtual.type = "INTEGER";
    return schema;
  };
  await assert.rejects(preflight.verificar(db), /DECIMAL/);
});
test("reserva expirada libera quota de cupom sem depender de abrir o painel", async (t) => {
  const { s, m, body, clock } = await fixture(t);
  const c = await m.Conta.create({
    id: "cupom-expirado",
    empresa_id: 1,
    email: "cupom@teste.com",
    nome: "Cliente",
    senha: "hash",
  });
  await s.cupom(
    1,
    {
      codigo: "VOLTA",
      dados: {
        tipo: "fixo",
        valor: 1,
        limite: 1,
        por_cliente: 1,
        primeira: true,
      },
    },
    1,
  );
  const b = { ...body(), cupom: "VOLTA" };
  const out = await s.pedido(await s.loja(1), b, c);
  clock(new Date("2026-11-28T13:00:00Z"));
  assert.equal(
    s.pedidoDTO(await m.Pedido.findByPk(out.pedido.id)).estado,
    "expirado",
  );
  const next = await s.pedido(
    await s.loja(1),
    { ...b, chave: "pedido_novo_123456" },
    c,
  );
  assert.equal(next.pedido.desconto, 1);
});
test("item desativado não é vendido e exclusão não deixa pedido em andamento órfão", async (t) => {
  const { s, ERP, body } = await fixture(t);
  const p = await ERP.Produto.findByPk("kg");
  await p.update({ ativo: "nao" });
  assert.ok(
    !(await s.catalogo(await s.loja(1))).produtos.some((p) => p.id === "kg"),
  );
  await assert.rejects(s.pedido(await s.loja(1), body()), /indisponível/);
  await p.update({ ativo: "sim" });
  const out = await s.pedido(await s.loja(1), body());
  await assert.rejects(
    ERP.Produto.destroy({ where: { id: "kg", empresa_id: 1 } }),
    /preservar seu histórico/,
  );
  await s.mudarPedido(1, out.pedido.id, { acao: "cancelar" }, 1);
  await ERP.Produto.destroy({ where: { id: "kg", empresa_id: 1 } });
  assert.equal(await ERP.Produto.findByPk("kg"), null);
});
test("limite por IP não mistura todos os visitantes do proxy e ignora cabeçalhos sem confiança configurada", () => {
  const { clienteIP } = require("../../backend/ecommerce/limites");
  const req = {
    ip: "10.0.0.1",
    headers: { "x-forwarded-for": "1.1.1.1, 8.8.8.8" },
  };
  assert.equal(clienteIP(req, {}), "10.0.0.1");
  assert.equal(clienteIP(req, { ECOMMERCE_PROXY_HOPS: "1" }), "8.8.8.8");
  assert.equal(clienteIP(req, { ECOMMERCE_PROXY_HOPS: "2" }), "1.1.1.1");
  assert.equal(
    clienteIP(
      { ...req, headers: { "x-forwarded-for": "falso" } },
      { ECOMMERCE_PROXY_HOPS: "1" },
    ),
    "10.0.0.1",
  );
});
test("troca de domínio principal é atômica e vínculo removido exige nova prova", async (t) => {
  const { s, m } = await fixture(t),
    proofs = {};
  const domains = require("../../backend/ecommerce/dominios").criar(s, {
    resolver: async (name) => [[proofs[name]]],
    lookup: async () => [{ address: "8.8.8.8" }],
    tlsCheck: async () => true,
    rotaCheck: async () => true,
  });
  const first = await domains.adicionar(
    1,
    { host: "primeiro.exemplo.com.br", principal: true },
    1,
  );
  proofs[first.txt.nome] = first.txt.valor;
  await domains.verificar(1, first.id, 1);
  const second = await domains.adicionar(
    1,
    { host: "segundo.exemplo.com.br", principal: true },
    1,
  );
  assert.equal(
    await m.Dominio.count({
      where: { empresa_id: 1, principal: true, verificado: true },
    }),
    1,
  );
  proofs[second.txt.nome] = second.txt.valor;
  await domains.verificar(1, second.id, 1);
  assert.equal(
    await m.Dominio.count({
      where: { empresa_id: 1, principal: true, verificado: true },
    }),
    1,
  );
  assert.equal((await m.Dominio.findByPk(first.id)).principal, false);
  await domains.remover(1, second.id, 1);
  assert.equal((await m.Dominio.findByPk(second.id)).ativo, false);
  const next = await domains.adicionar(
    2,
    { host: second.host, principal: true },
    2,
  );
  assert.notEqual(next.txt.valor, second.txt.valor);
  assert.equal(next.verificado, false);
});

test("carga local: catálogos de 10, 250 e 1.000 itens mantêm página e consultas limitadas", async (t) => {
  const { s, ERP, m, db } = await fixture(t),
    loja = await s.loja(1),
    { performance } = require("node:perf_hooks");
  let anteriores = 0;
  for (const tamanho of [10, 250, 1000]) {
    const produtos = [],
      publicacoes = [];
    for (let i = anteriores; i < tamanho; i++) {
      const id = "carga-" + i;
      produtos.push({
        id,
        empresa_id: 1,
        nome: "Carga " + String(i).padStart(4, "0"),
        tipo: "produto",
        preco: 10 + i,
        estoqueAtual: 5,
        unidade: "UN",
      });
      publicacoes.push({
        id: require("node:crypto").randomUUID(),
        empresa_id: 1,
        produto_id: id,
        canal: "loja",
        ativo: true,
        busca: "carga " + i,
      });
    }
    await ERP.Produto.bulkCreate(produtos);
    await m.Publicacao.bulkCreate(publicacoes);
    anteriores = tamanho;
    const original = db.query.bind(db);
    let consultas = 0;
    db.query = (...args) => {
      consultas++;
      return original(...args);
    };
    const inicio = performance.now(),
      resultado = await s.catalogo(loja, { limit: 24 });
    const tempo = performance.now() - inicio;
    db.query = original;
    assert.equal(resultado.produtos.length, Math.min(24, tamanho + 2));
    assert.equal(resultado.total, tamanho + 2);
    assert.ok(consultas <= 4);
    t.diagnostic(
      `${tamanho} itens: ${tempo.toFixed(2)} ms; ${consultas} consultas; página ${resultado.produtos.length}`,
    );
  }
  const inicio = performance.now();
  const resultados = await Promise.all(
    Array.from({ length: 20 }, () => s.catalogo(loja, { limit: 24 })),
  );
  assert.ok(resultados.every((r) => r.produtos.length === 24));
  t.diagnostic(
    `20 leituras simultâneas em SQLite local: ${(performance.now() - inicio).toFixed(2)} ms; sem erro. Não representa TiDB/Render.`,
  );
});
