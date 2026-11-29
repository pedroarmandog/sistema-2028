const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { preparar } = require("./fixture.cjs"),
  V = require("../../backend/planosPacotes/validacao");
test("calendário respeita meses, dias escolhidos, limites de validade e datas duplicadas", () => {
  assert.deepEqual(
    V.recorrencia(
      {
        tipo: "mensal",
        quantidade: 3,
        hora: "10:00",
        servicoId: "banho",
        inicio: "2027-01-31",
      },
      "2027-01-01",
      "2027-04-01",
    ).map((x) => x.data),
    ["2027-01-31", "2027-02-28", "2027-03-31"],
  );
  assert.equal(
    V.recorrencia(
      { tipo: "semana", quantidade: 4, hora: "10:00", dias: [6] },
      "2026-12-01",
      "2026-12-31",
    ).length,
    4,
  );
  assert.throws(() =>
    V.recorrencia(
      {
        tipo: "personalizada",
        quantidade: 2,
        hora: "10:00",
        datas: ["2026-12-02", "2026-12-02"],
      },
      "2026-12-01",
      "2026-12-31",
    ),
  );
  assert.throws(() => V.dia("2027-02-30"));
});
test("checkout concorrente é idempotente; excesso provoca rollback integral", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    links = await f.s.m.Vinculo.findAll(),
    body = { executados: [{ servicoId: "banho-1", quantidade: 1 }] };
  const r = await Promise.all([
    f.call(
      1,
      "agendamentos/" + links[0].agendamento_id + "/checkout",
      "POST",
      body,
    ),
    f.call(
      1,
      "agendamentos/" + links[0].agendamento_id + "/checkout",
      "POST",
      body,
    ),
  ]);
  assert.ok(r.every((x) => x.status === 200));
  assert.equal(await f.s.m.Consumo.count(), 1);
  const row = await f.s.m.Contrato.findByPk(c.id),
    d = structuredClone(row.dados);
  d.itens[0].consumida = 4;
  await row.update({ dados: d });
  await f.ERP.Agendamento.update(
    { dataAgendamento: new Date(f.hoje + "T10:00:00-03:00") },
    { where: { id: links[1].agendamento_id } },
  );
  const antes = await f.s.m.Atendimento.count();
  const excess = await f.call(
    1,
    "agendamentos/" + links[1].agendamento_id + "/checkout",
    "POST",
    body,
  );
  assert.equal(excess.status, 409);
  assert.equal(await f.s.m.Atendimento.count(), antes);
  assert.equal(await f.s.m.Consumo.count(), 1);
  assert.equal(
    (await f.ERP.Agendamento.findByPk(links[1].agendamento_id)).status,
    "agendado",
  );
});
test("agenda existente finaliza plano em transação, permite reagendar uma ocorrência e preserva convencional", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    links = await f.s.m.Vinculo.findAll();
  const agenda = f.load("backend/services/clientePortal/agenda.js"),
    ag = await f.ERP.Agendamento.findByPk(links[0].agendamento_id);
  await assert.rejects(
    agenda.atualizarOficial(f.ERP, ag, { valor: 100 }, 1),
    /cobrança própria/,
  );
  await agenda.atualizarOficial(f.ERP, ag, { horario: "12:00" }, 1);
  assert.equal(await f.s.m.Consumo.count(), 0);
  assert.equal(
    (await f.ERP.Agendamento.findByPk(links[1].agendamento_id)).horario.slice(
      0,
      5,
    ),
    "10:00",
  );
  await agenda.atualizarOficial(f.ERP, ag, { status: "checkin" }, 1);
  assert.equal(await f.s.m.Consumo.count(), 0);
  await agenda.atualizarOficial(
    f.ERP,
    ag,
    { status: "concluido", totalPago: 0 },
    1,
  );
  const consumo = await f.s.m.Consumo.findOne();
  assert.equal(consumo.usuario_id, 1);
  await assert.rejects(
    agenda.atualizarOficial(f.ERP, ag, { status: "agendado" }, 1),
    /Estorne/,
  );
  const convencional = await f.ERP.Agendamento.create({
    empresa_id: 2,
    petId: 2,
    dataAgendamento: new Date(),
    horario: "14:00",
    servico: "Avulso",
    servicos: [],
    valor: 90,
  });
  await f.s.m.Config.update({ liberado: false }, { where: { empresa_id: 2 } });
  await agenda.atualizarOficial(
    f.ERP,
    convencional,
    { status: "concluido", totalPago: 90 },
    2,
  );
  assert.equal(Number((await convencional.reload()).totalPago), 90);
  assert.equal(await f.s.m.Consumo.count(), 1);
});
test("renovação futura mantém atendimentos já contratados; antecipação exige confirmação explícita", async (t) => {
  const f = await preparar(t),
    { c, b } = await f.contratar();
  const cedo = await f.call(1, "contratos/" + c.id + "/renovar", "POST", {
    ...b,
    chave: crypto.randomUUID(),
    recorrencia: { tipo: "nenhuma" },
  });
  assert.equal(cedo.status, 409);
  const novo = await f.call(1, "contratos/" + c.id + "/renovar", "POST", {
    ...b,
    chave: crypto.randomUUID(),
    inicio: V.somar(c.fim, 1),
    recorrencia: { tipo: "nenhuma" },
  });
  assert.equal(novo.status, 201);
  assert.equal(
    await f.ERP.Agendamento.count({
      where: { empresa_id: 1, status: "agendado" },
    }),
    4,
  );
  const link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
  const r = await f.call(
    1,
    "agendamentos/" + link.agendamento_id + "/checkout",
    "POST",
    { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
test("recebimento é isolado e alterações financeiras externas de pacote são bloqueadas", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar();
  const r = await f.api(1, "/api/vendas/" + c.venda_id, "DELETE");
  assert.equal(r.status, 409);
  assert.equal(
    (await f.api(1, "/api/contas-receber/" + c.receber_id, "DELETE")).status,
    409,
  );
  const b = { chave: crypto.randomUUID(), valor: 30, formaPagamento: "Pix" };
  assert.equal(
    (await f.call(2, "contratos/" + c.id + "/receber", "POST", b)).status,
    404,
  );
  assert.equal(
    (await f.call(1, "contratos/" + c.id + "/receber", "POST", b)).status,
    200,
  );
  assert.equal(
    (
      await f.call(1, "contratos/" + c.id + "/receber", "POST", {
        ...b,
        valor: 31,
      })
    ).status,
    409,
  );
});
test("configuração pode pausar e reativar; usuário não libera comercialmente a si mesmo", async (t) => {
  const f = await preparar(t);
  assert.equal(
    (await f.call(1, "config", "PUT", { ativo: false, liberado: true })).status,
    200,
  );
  assert.equal((await f.call(1, "planos", "POST", f.body())).status, 403);
  assert.equal(
    (await f.call(1, "config", "PUT", { corRelatorio: "#123456" })).status,
    200,
  );
  assert.equal((await f.s.m.Config.findByPk(1)).ativo, false);
  assert.equal((await f.call(1, "config", "PUT", { ativo: true })).status, 200);
  await f.s.m.Config.update({ liberado: false }, { where: { empresa_id: 1 } });
  assert.equal(
    (await f.call(1, "config", "PUT", { liberado: true, ativo: true })).status,
    403,
  );
  assert.equal(
    (
      await f.api(1, "/api/admin/planos-pacotes/empresas/2", "PUT", {
        liberado: true,
      })
    ).status,
    401,
  );
});
test("receitas de pacote usam a data do pagamento no caixa, sem duplicar a venda ou alterar convencionais", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    financeiro = f.load("backend/planosPacotes/financeiro.js");
  await f.call(1, "contratos/" + c.id + "/receber", "POST", {
    chave: crypto.randomUUID(),
    valor: 100,
    formaPagamento: "Pix",
  });
  const venda = await f.ERP.Venda.findByPk(c.venda_id),
    pagamentos = structuredClone(venda.pagamentos);
  pagamentos[0].data = "2027-01-10T13:00:00Z";
  await venda.update({ data: new Date("2026-12-01T13:00:00Z"), pagamentos });
  const inicio = new Date("2027-01-10T00:00:00-03:00"),
    fim = new Date("2027-01-10T23:59:59-03:00");
  const comum = {
    id: 900,
    cliente: "Convencional",
    totalPago: 50,
    pagamentos: [{ valor: 50 }],
  };
  const ajustados = await financeiro.ajustarVendas(
    1,
    inicio,
    fim,
    [comum],
    f.s,
  );
  assert.equal(ajustados.length, 2);
  assert.equal(ajustados[0], comum);
  assert.equal(ajustados[1].totalPago, 100);
  assert.equal(+new Date(ajustados[1].data), +new Date(pagamentos[0].data));
  assert.equal(await financeiro.ajustarEntradas(1, inicio, fim, f.s), 100);
  assert.equal(
    await financeiro.ajustarEntradas(
      1,
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-02T00:00:00Z"),
      f.s,
    ),
    -100,
  );
  assert.deepEqual(await financeiro.ajustarVendas(2, inicio, fim, [], f.s), []);
});
test("séries financeiras movem apenas receitas de pacotes para o dia real do recebimento", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    financeiro = f.load("backend/planosPacotes/financeiro.js");
  const v = await f.ERP.Venda.findByPk(c.venda_id);
  await v.update({
    status: "pago",
    totalPago: 260,
    data: new Date("2026-12-01T13:00:00Z"),
    pagamentos: [
      { origem: "pacote", valor: 260, data: "2026-12-02T13:00:00Z" },
    ],
  });
  const serie = await financeiro.ajustarSerie(
    1,
    [
      { dia: "2026-12-01", total: 310 },
      { dia: "2026-12-02", total: 20 },
    ],
    f.s,
  );
  assert.equal(serie.find((x) => x.dia === "2026-12-01").total, 50);
  assert.equal(serie.find((x) => x.dia === "2026-12-02").total, 280);
  assert.equal(
    serie.reduce((n, x) => n + x.total, 0),
    330,
  );
});
test("financeiro não duplica recebível e venda: saldo previsto líquido e recebimento canônico da venda", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    F = f.load("backend/planosPacotes/financeiro.js"),
    { Op, fn, col } = require("sequelize");
  await f.call(1, "contratos/" + c.id + "/receber", "POST", {
    chave: crypto.randomUUID(),
    valor: 100,
    formaPagamento: "Pix",
  });
  const vendas = await F.consultarVendas(
    f.ERP.Venda,
    1,
    {
      where: { empresa_id: 1, status: { [Op.in]: ["pendente", "parcial"] } },
      attributes: ["id"],
    },
    f.s,
  );
  assert.equal(vendas.length, 0);
  const pend = await F.consultarReceber(
    f.ERP.ContaReceber,
    1,
    {
      where: { empresa_id: 1, status: { [Op.in]: ["pendente", "parcial"] } },
      attributes: [
        [fn("DATE", col("dataVencimento")), "dia"],
        [fn("SUM", col("valor")), "total"],
      ],
      group: [fn("DATE", col("dataVencimento"))],
      raw: true,
    },
    f.s,
  );
  assert.equal(pend[0].total, 160);
  await f.call(1, "contratos/" + c.id + "/receber", "POST", {
    chave: crypto.randomUUID(),
    valor: 160,
    formaPagamento: "Pix",
  });
  const cr = await F.consultarReceber(
    f.ERP.ContaReceber,
    1,
    { where: { empresa_id: 1, status: "pago" } },
    f.s,
  );
  assert.equal(cr.length, 0);
  assert.equal(Number((await f.ERP.Venda.findByPk(c.venda_id)).totalPago), 260);
});
test("admin legítimo libera somente empresa mapeada por CNPJ; outro tenant não ganha acesso", async (t) => {
  const f = await preparar(t);
  await f.ERP.Admin.create({
    id: 1,
    nome: "Admin",
    sobrenome: "Teste",
    email: "admin@example.test",
    senha: "teste-secret",
    cpf: "12345678901",
    telefone: "31999990000",
  });
  const token = f
    .load("backend/middleware/authAdmin.js")
    .gerarToken({ id: 1, email: "admin@example.test", nome: "Admin" });
  const r = await f.api(
    null,
    "/api/admin/planos-pacotes/empresas/1",
    "PUT",
    { liberado: false },
    { Authorization: "Bearer " + token },
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await f.s.m.Config.findByPk(1)).liberado, false);
  assert.equal((await f.s.m.Config.findByPk(2)).liberado, true);
  assert.equal((await f.s.m.Config.findByPk(3)).liberado, true);
  assert.equal((await f.call(1, "planos", "POST", f.body())).status, 403);
});
test("migração cria somente tabelas próprias, é repetível e não altera cadastros existentes", async (t) => {
  const f = await require("../multiempresa/fixture.cjs").fixture(t),
    mod = f.load("backend/planosPacotes/modelos.js"),
    q = f.db.getQueryInterface();
  const antes = await f.ERP.Produto.count(),
    campos = Object.keys(
      await q.describeTable(f.ERP.Agendamento.getTableName()),
    );
  await mod.migrar(f.db);
  const m = mod.modelos(f.db);
  assert.equal(Object.keys(m).length, 8);
  await m.Config.create({
    empresa_id: 1,
    liberado: true,
    dados: { teste: "preservado" },
  });
  await mod.migrar(f.db);
  assert.equal((await m.Config.findByPk(1)).dados.teste, "preservado");
  assert.equal(await f.ERP.Produto.count(), antes);
  assert.deepEqual(
    Object.keys(await q.describeTable(f.ERP.Agendamento.getTableName())),
    campos,
  );
});
test("módulo sem migração retorna 503 próprio e não interrompe dados convencionais", async (t) => {
  const f = await require("../multiempresa/fixture.cjs").fixture(t);
  const modulo = f.load("backend/planosPacotes/index.js").instalar(f.app, {
    ERP: f.ERP,
    authUser: f.load("backend/middleware/authUser.js").authUser,
    authAdmin: f.load("backend/middleware/authAdmin.js").authAdmin,
    midias: {},
    iniciar: false,
    adiar: true,
  });
  assert.equal(f.db.models.PacotesConfig, undefined);
  modulo.iniciar();
  const r = await f.api(1, "/api/planos-pacotes/config");
  assert.equal(r.status, 503);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal((await f.api(1, "/api/itens")).status, 200);
});
test("IDs legados acima de dez mil são aceitos na contratação", async (t) => {
  const f = await preparar(t),
    p = await f.call(1, "planos", "POST", f.body());
  await f.ERP.Cliente.create({
    id: 184307,
    nome: "Tutor legado de teste",
    empresa_id: 1,
  });
  await f.ERP.Pet.create({
    id: 120004,
    nome: "Pet legado de teste",
    cliente_id: 184307,
    empresa_id: 1,
  });
  const r = await f.call(1, "contratos", "POST", {
    chave: crypto.randomUUID(),
    planoId: p.body.id,
    clienteId: 184307,
    petId: 120004,
    inicio: f.hoje,
    recorrencia: { tipo: "nenhuma" },
    formaPagamento: "Pix",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.cliente_id, 184307);
});
test("ocorrência futura não pode consumir saldo antes da data real do atendimento", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    links = await f.s.m.Vinculo.findAll({ order: [["agendamento_id", "ASC"]] });
  const r = await f.call(
    1,
    "agendamentos/" + links[1].agendamento_id + "/checkout",
    "POST",
    { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
  );
  assert.equal(r.status, 409);
  assert.equal(await f.s.m.Consumo.count(), 0);
});
test("check-in pode complementar informações sem trocar horário de chegada e valida profissional da empresa", async (t) => {
  const f = await preparar(t);
  await f.contratar();
  const l = await f.s.m.Vinculo.findOne({ order: [["agendamento_id", "ASC"]] });
  await f.ERP.Profissional.create({
    id: 1,
    codigo: "PROF-A",
    nome: "Profissional A",
    empresa_id: 1,
    status: "ativo",
  });
  await f.ERP.Profissional.create({
    id: 2,
    codigo: "PROF-B",
    nome: "Profissional B",
    empresa_id: 2,
    status: "ativo",
  });
  const a = await f.call(
    1,
    "agendamentos/" + l.agendamento_id + "/checkin",
    "POST",
    {},
  );
  assert.equal(a.status, 200);
  const b = await f.call(
    1,
    "agendamentos/" + l.agendamento_id + "/checkin",
    "POST",
    { pelagem: "Alguns nós", profissionalId: 1 },
  );
  assert.equal(b.status, 200);
  assert.equal(b.body.chegada, a.body.chegada);
  assert.equal(b.body.checkin.pelagem, "Alguns nós");
  assert.equal(
    (await f.ERP.Agendamento.findByPk(l.agendamento_id)).profissional,
    "Profissional A",
  );
  assert.equal(
    (
      await f.call(1, "agendamentos/" + l.agendamento_id + "/checkin", "POST", {
        profissionalId: 2,
      })
    ).status,
    404,
  );
});
