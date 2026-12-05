"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("../planos-pacotes/fixture.cjs");
async function fixture(t) {
  const f = await preparar(t);
  for (const nome of ["Campanha", "Contato"])
    f.ERP[nome] = f.load("backend/models/" + nome + ".js")(f.db);
  const bloqueados = new Set();
  const s = f.load("backend/relacionamento/servico.js").criar({
    ERP: f.ERP,
    pacotes: () => f.s,
    agora: () => new Date(),
    verificarComunicacao: async (emp, phone) => ({
      permitido: !bloqueados.has(phone),
    }),
    midias: {
      ler: async () => ({ bytes: Buffer.from("test"), tipo: "image/png" }),
    },
  });
  await f.load("backend/scripts/preparar-relacionamento.js").preparar(f.db);
  await f.ERP.Campanha.sync();
  await f.ERP.Contato.sync();
  for (const id of [1, 2, 3]) {
    await f.ERP.Cliente.update(
      { telefone: "3199999000" + id, ativo: true },
      { where: { id } },
    );
    await s.salvarConfig(
      id,
      {
        ativo: true,
        automacoes: true,
        segmentacao: true,
        campanhas: true,
        mcp: true,
        permissoes: {
          [id]: [
            "consultar",
            "segmentar",
            "criar",
            "aprovar",
            "executar",
            "exportar",
          ],
        },
      },
      id,
    );
    await f.ERP.Produto.update(
      { marca: "Foster", categoria: "Ração" },
      { where: { id: "produto-" + id } },
    );
    await f.ERP.Venda.create({
      empresa_id: id,
      clienteId: id,
      status: "pago",
      data: new Date(),
      itens: [
        {
          produto: {
            id: "produto-" + id,
            nome: "Ração Foster",
            marca: "Foster",
            categoria: "Ração",
          },
          quantidade: 2,
          valorUnitario: 10,
          total: 20,
        },
      ],
    });
  }
  const ctx = (id) => ({ empresa: id, usuario: id });
  const seg = async (id) =>
    s.segmentar(ctx(id), {
      nome: "Foster",
      filtros: { modo: "E", regras: [{ campo: "marca", valor: "foster" }] },
    });
  const nova = async (id) =>
    s.campanhas.nova(ctx(id), {
      chave: crypto.randomUUID(),
      segmentacao_id: (await seg(id)).id,
      nome: "Campanha",
      texto: "Olá, {nome_cliente}!",
    });
  return { ...f, srel: s, ctx, seg, nova, bloqueados };
}
test("três empresas: vendas reais, deduplicação, cancelamentos, estorno parcial e isolamento", async (t) => {
  const f = await fixture(t),
    s = f.srel;
  await f.ERP.Venda.create({
    empresa_id: 1,
    clienteId: 1,
    status: "cancelado",
    itens: [{ produto: { id: "produto-1" }, quantidade: 999, total: 999 }],
  });
  await f.ERP.Venda.create({
    empresa_id: 1,
    clienteId: 2,
    status: "pago",
    itens: [{ produto: { id: "produto-1" }, quantidade: 999, total: 999 }],
  });
  await f.ERP.Venda.create({
    empresa_id: 1,
    clienteId: 1,
    status: "pago",
    itens: [
      {
        produto: { id: "produto-1", marca: "Foster" },
        quantidade: 4,
        quantidadeDevolvida: 3,
        valorUnitario: 10,
        total: 40,
      },
    ],
  });
  for (const id of [1, 2, 3]) {
    const r = await f.seg(id);
    assert.equal(r.quantidade, 1);
    assert.equal(r.registros[0].cliente_id, id);
    assert.equal(r.registros[0].valor_gasto, id === 1 ? 30 : 20);
    assert.equal("telefone" in r.registros[0], false);
  }
  await assert.rejects(
    () => s.propria(s.m.Segmentacao, 2, "foreign"),
    /encontrado/,
  );
});
test("rascunho não enfileira; versão aprovada é obrigatória, mudanças invalidam e dupla execução não duplica", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    c = await f.nova(1),
    ctx = f.ctx(1);
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  await assert.rejects(() => s.campanhas.executar(ctx, c.id), /aprovação/);
  let preview = await s.campanhas.visualizar(ctx, c.id);
  await assert.rejects(
    () =>
      s.campanhas.aprovar({ ...ctx, mcp: true }, c.id, {
        confirmar: true,
        hash: preview.hash,
        versao: preview.versao,
      }),
    /painel/,
  );
  await s.campanhas.aprovar(ctx, c.id, {
    confirmar: true,
    hash: preview.hash,
    versao: preview.versao,
  });
  await s.campanhas.editar(ctx, c.id, {
    texto: "Olá de novo, {nome_cliente}!",
  });
  await assert.rejects(() => s.campanhas.executar(ctx, c.id), /aprovação/);
  await assert.rejects(
    () =>
      s.campanhas.aprovar(ctx, c.id, {
        confirmar: true,
        hash: preview.hash,
        versao: preview.versao,
      }),
    /alterado/,
  );
  preview = await s.campanhas.visualizar(ctx, c.id);
  await s.campanhas.aprovar(ctx, c.id, {
    confirmar: true,
    hash: preview.hash,
    versao: preview.versao,
  });
  const r = await Promise.all([
    s.campanhas.executar(ctx, c.id),
    s.campanhas.executar(ctx, c.id),
  ]);
  assert.equal(r.filter((x) => x.reutilizada).length, 1);
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  const e = await f.ERP.EnvioAgendado.findOne();
  assert.equal(await s.campanhas.validar(e), true);
  await f.ERP.Cliente.update({ telefone: "31988880000" }, { where: { id: 1 } });
  assert.equal(await s.campanhas.validar(e), false);
  await assert.rejects(
    () => s.campanhas.visualizar(f.ctx(2), c.id),
    /encontrad/,
  );
});
test("aprovação revogada, opt-out e desativação bloqueiam na última checagem sem alterar campanhas antigas", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    c = await f.nova(1),
    ctx = f.ctx(1);
  const p = await s.campanhas.visualizar(ctx, c.id);
  await s.campanhas.aprovar(ctx, c.id, {
    confirmar: true,
    hash: p.hash,
    versao: p.versao,
  });
  f.bloqueados.add("5531999990001");
  const r = await s.campanhas.executar(ctx, c.id);
  assert.equal(r.quantidade, 0);
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  const cf = await s.config(1);
  await cf.update({ ativo: false });
  await assert.rejects(() => s.campanhas.visualizar(ctx, c.id), /habilitada/);
  assert.equal((await s.escopos(1, 1)).length, 0);
});
test("idempotência vinculada ao conteúdo, e permissões de ações não são herdadas por administrador", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    seg = await f.seg(1),
    b = {
      chave: "mesma-chave",
      segmentacao_id: seg.id,
      nome: "Oferta",
      texto: "Olá!",
    };
  const a = await s.campanhas.nova(f.ctx(1), b),
    r = await s.campanhas.nova(f.ctx(1), b);
  assert.equal(a.id, r.id);
  await assert.rejects(
    () => s.campanhas.nova(f.ctx(1), { ...b, texto: "Outra" }),
    /Chave/,
  );
  const c = await s.config(1);
  await c.update({ dados: { ...c.dados, permissoes: {} } });
  await assert.rejects(() => s.campanhas.nova(f.ctx(1), b), /individual/);
});
test("extrato multi-serviço acompanha consumo único, estornos, cancelamento, futuro real e IDOR", async (t) => {
  const f = await fixture(t),
    { c } = await f.contratar(),
    get = () =>
      f.load("backend/relacionamento/extrato.js").consultar(f.srel, 1, c.id);
  let x = await get();
  assert.equal(x.total_servicos, 5);
  assert.equal(x.restantes, 5);
  const v = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
  await f.call(1, "agendamentos/" + v.agendamento_id + "/checkout", "POST", {
    executados: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  x = await get();
  assert.equal(x.utilizados, 1);
  assert.equal(x.restantes, 4);
  assert.equal(x.servicos[1].utilizados, 0);
  await f.call(1, "agendamentos/" + v.agendamento_id + "/checkout", "POST", {
    executados: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  assert.equal((await get()).utilizados, 1);
  await assert.rejects(
    () =>
      f.load("backend/relacionamento/extrato.js").consultar(f.srel, 2, c.id),
    /encontrado/,
  );
  await assert.rejects(
    () =>
      f
        .load("backend/relacionamento/extrato.js")
        .consultar(f.srel, 1, c.id, { clienteId: 2 }),
    /encontrado/,
  );
  await f.ERP.Agendamento.update(
    { status: "cancelado" },
    { where: { empresa_id: 1, status: "agendado" } },
  );
  assert.equal((await get()).proximo_agendamento, null);
});
test("eventos padrão desligados, chave durável evita duplicidade e falha de comunicação não consome pacote", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    { c } = await f.contratar();
  await s.automacoes.seed(1);
  assert.equal(
    await f.ERP.MensagemAutomatica.count({
      where: { empresaId: 1, ativo: true },
    }),
    0,
  );
  assert.equal(
    await s.automacoes.registrar(1, "extrato_pacote", c.id, "evento", {
      contrato_id: c.id,
    }),
    null,
  );
  await f.ERP.MensagemAutomatica.update(
    { ativo: true },
    { where: { empresaId: 1, tipo: "extrato_pacote" } },
  );
  const a = await s.automacoes.registrar(1, "extrato_pacote", c.id, "evento", {
      contrato_id: c.id,
    }),
    b = await s.automacoes.registrar(1, "extrato_pacote", c.id, "evento", {
      contrato_id: c.id,
    });
  assert.equal(a.id, b.id);
  await s.automacoes.processar();
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  await s.automacoes.processar();
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  assert.equal(await f.s.m.Consumo.count(), 0);
  const envio = await f.ERP.EnvioAgendado.findOne();
  assert.equal(await s.automacoes.validar(envio), true);
  f.bloqueados.add("5531999990001");
  assert.equal(await s.automacoes.validar(envio), false);
});
test("MCP antigo só leitura, escopos novos explícitos e sem SQL ou empresa no corpo", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    mcp = f.load("backend/relacionamento/mcp.js"),
    ro = {
      empresa: 1,
      usuario: 1,
      scopes: [
        "marketing",
        "clientes",
        "vendas",
        "estoque",
        "agenda",
        "pets",
        "planos",
      ],
    };
  assert.equal(
    mcp.listar(ro).some((x) => x.name === "executar_campanha"),
    false,
  );
  assert.equal(
    mcp.listar(ro).some((x) => x.name === "criar_campanha"),
    false,
  );
  await assert.rejects(
    () => mcp.executar(s, ro, "criar_campanha", {}),
    /autorização/,
  );
  await assert.rejects(
    () => mcp.executar(s, ro, "consultar_itens_vendas", { empresa_id: 2 }),
    /Parâmetros/,
  );
  await assert.rejects(
    () => mcp.executar(s, ro, "consultar_itens_vendas", { sql: "SELECT *" }),
    /Parâmetros/,
  );
  await assert.rejects(
    () => s.permitir({ ...ro, mcp: true }, "executar"),
    /OAuth/,
  );
});
test("migração incremental repete sem alterar dados e tabelas ausentes falham somente no novo módulo", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    total = await f.ERP.Venda.count();
  await f.load("backend/scripts/preparar-relacionamento.js").preparar(f.db);
  assert.equal(await f.ERP.Venda.count(), total);
  await s.m.Campanha.drop();
  const s2 = f.load("backend/relacionamento/servico.js").criar({ ERP: f.ERP });
  await assert.rejects(() => s2.pronto(), /preparar-relacionamento/);
  assert.equal(await f.ERP.Venda.count(), total);
});
test("fila existente: claim concorrente, desconexão, revogação final e resultado incerto sem reenvio", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    F = f.load("backend/relacionamento/fila.js"),
    c = await f.nova(1),
    p = await s.campanhas.visualizar(f.ctx(1), c.id);
  await s.campanhas.aprovar(f.ctx(1), c.id, {
    confirmar: true,
    hash: p.hash,
    versao: p.versao,
  });
  await s.campanhas.executar(f.ctx(1), c.id);
  let env = await f.ERP.EnvioAgendado.findOne(),
    n = 0;
  const off = { isConectado: () => false };
  await F.processar(s, env, off, null, () => true);
  assert.equal(env.status, "pendente");
  const whatsapp = {
    isConectado: () => true,
    enviarMensagem: async (...args) => {
      await args[4].autorizar();
      n++;
      return { sucesso: false, incerto: true };
    },
  };
  await Promise.all([
    F.processar(s, env, whatsapp, null, () => true),
    F.processar(
      s,
      await f.ERP.EnvioAgendado.findByPk(env.id),
      whatsapp,
      null,
      () => true,
    ),
  ]);
  await env.reload();
  assert.equal(n, 1);
  assert.equal(env.status, "erro");
  assert.match(env.erroMensagem, /incerto/);
  await F.processar(s, env, whatsapp, null, () => true);
  assert.equal(n, 1);
  const old = await f.ERP.EnvioAgendado.create({
    empresaId: 1,
    telefoneDestino: "31999990001",
    conteudoFinal: "Antigo",
    status: "enviando",
    dataAgendada: new Date(),
    contexto: { clienteId: 1 },
  });
  await f.ERP.EnvioAgendado.update(
    { updatedAt: new Date(Date.now() - 600000) },
    { where: { id: old.id }, silent: true },
  );
  await F.recuperar(f.ERP, new Date());
  assert.equal((await old.reload()).status, "enviando");
});
test("AND exige produto e marca no mesmo item; nunca comprou examina histórico anterior ao período", async (t) => {
  const f = await fixture(t),
    s = f.srel;
  await f.ERP.Produto.create({
    id: "outro",
    empresa_id: 1,
    nome: "Outro",
    marca: "Outra",
    tipo: "produto",
  });
  await f.ERP.Venda.create({
    empresa_id: 1,
    clienteId: 1,
    status: "pago",
    data: new Date(),
    itens: [
      {
        produto: { id: "outro", nome: "Outro", marca: "Outra" },
        quantidade: 1,
        total: 10,
      },
    ],
  });
  let r = await s.segmentar(f.ctx(1), {
    nome: "E",
    filtros: {
      modo: "E",
      regras: [
        { campo: "produto", valor: "outro" },
        { campo: "marca", valor: "Foster" },
      ],
    },
  });
  assert.equal(r.quantidade, 0);
  r = await s.segmentar(f.ctx(1), {
    nome: "OU",
    filtros: {
      modo: "OU",
      regras: [
        { campo: "produto", valor: "outro" },
        { campo: "marca", valor: "Foster" },
      ],
    },
  });
  assert.equal(r.quantidade, 1);
  await f.ERP.Venda.create({
    empresa_id: 1,
    clienteId: 1,
    status: "pago",
    data: new Date("2024-01-01"),
    itens: [
      { produto: { id: "outro", nome: "Outro" }, quantidade: 1, total: 10 },
    ],
  });
  r = await s.segmentar(f.ctx(1), {
    nome: "Nunca",
    filtros: {
      modo: "E",
      regras: [{ campo: "nunca_comprou_produto", valor: "outro" }],
    },
  });
  assert.equal(r.quantidade, 0);
});
test("HTTP exige autenticação, origem, permissão e empresa; cliente não altera configuração administrativa", async (t) => {
  const f = await fixture(t),
    s = f.srel,
    r = f.load("backend/relacionamento/rotas.js").criar(s, {
      authUser: f.load("backend/middleware/authUser.js").authUser,
      authAdmin: f.load("backend/middleware/authAdmin.js").authAdmin,
    });
  f.app.use("/api/relacionamento", r);
  const headers = { "X-PetHub-Relacionamento": "1" };
  assert.equal((await f.api(null, "/api/relacionamento/status")).status, 401);
  assert.equal((await f.api(1, "/api/relacionamento/status")).status, 200);
  assert.equal(
    (
      await f.api(1, "/api/relacionamento/segmentacoes", "POST", {
        nome: "Teste",
        filtros: { regras: [] },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.api(
        1,
        "/api/relacionamento/segmentacoes",
        "POST",
        { nome: "Teste", empresa_id: 2, filtros: { regras: [] } },
        headers,
      )
    ).status,
    400,
  );
  const id = (await f.seg(1)).id;
  assert.equal(
    (
      await f.api(
        2,
        "/api/relacionamento/segmentacoes/" + id + "/atualizar",
        "POST",
        {},
        headers,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await f.api(
        1,
        "/api/relacionamento/admin/empresas/1",
        "PATCH",
        {},
        headers,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await f.api(1, "/api/relacionamento/status", "GET", undefined, {
        Origin: "https://evil.example",
      })
    ).status,
    403,
  );
});
test("verificador de comunicação ausente falha fechado e não inventa consentimento", async (t) => {
  const f = await fixture(t),
    s = f.load("backend/relacionamento/servico.js").criar({ ERP: f.ERP });
  const el = await s.elegibilidade(1, await f.ERP.Cliente.findByPk(1));
  assert.equal(el.permitido, false);
  assert.match(el.motivo, /indisponível/);
});
test("recepcionista consulta somente pacotes do remetente e não altera a agenda nem o saldo", async (t) => {
  const f = await fixture(t),
    { c } = await f.contratar(),
    ass = { auditar: async () => {}, estado: async () => {} };
  const tools = f
    .load("backend/services/pethubIA/ferramentas.js")
    .criar({ ERP: f.ERP, m: {}, assinaturas: ass });
  const ctx = {
    empresaId: 1,
    telefone: "5531999990001",
    teste: true,
    contrato: { funcionalidades: ["agendamentos"] },
    dados: { permissoes: ["agendamentos"] },
    conversa: { id: "simulada" },
    job: { id: "simulado" },
  };
  const result = await tools.executar(ctx, "consultarPacotes", { petId: "1" });
  assert.equal(result.length, 1);
  assert.equal(result[0].contrato_id, c.id);
  await assert.rejects(
    () => tools.executar(ctx, "consultarPacotes", { petId: "2" }),
    /remetente/,
  );
  assert.equal(await f.s.m.Consumo.count(), 0);
  await assert.rejects(
    () =>
      tools.executar(
        { ...ctx, dados: { permissoes: [] } },
        "consultarPacotes",
        { petId: "1" },
      ),
    /autorizada/,
  );
});
