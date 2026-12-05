const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("../planos-pacotes/fixture.cjs");
async function fixture(t) {
  const f = await preparar(t);
  let clock = new Date();
  const bloqueados = new Set();
  const rel = f.load("backend/relacionamento/index.js");
  const s = rel.usar({
    ERP: f.ERP,
    pacotes: () => f.s,
    agora: () => clock,
    verificarComunicacao: async (_, phone) => ({
      permitido: !bloqueados.has(phone),
    }),
  });
  // Exercise durable dispatch directly; no real transport or external clients.
  s.acordar = () => {};
  await f.load("backend/scripts/preparar-relacionamento.js").preparar(f.db);
  await f.load("backend/scripts/preparar-atendimento.js").preparar(f.db);
  for (const id of [1, 2]) {
    await f.ERP.Cliente.update(
      { telefone: "3199999000" + id, ativo: true },
      { where: { id } },
    );
    await s.salvarConfig(
      id,
      {
        ativo: true,
        automacoes: true,
        segmentacao: false,
        campanhas: false,
        mcp: false,
        permissoes: {},
      },
      id,
    );
    await s.automacoes.seed(id);
  }
  const on = async (tipo, cfg = {}, emp = 1) =>
    f.ERP.MensagemAutomatica.update(
      { ativo: true, configuracaoEnvio: cfg },
      { where: { empresaId: emp, tipo } },
    );
  const avulso = () =>
    f.ERP.Agendamento.create({
      empresa_id: 1,
      petId: 1,
      dataAgendamento: new Date(),
      horario: "10:00",
      servico: "Banho",
      servicos: [],
      status: "agendado",
      valor: 90,
    });
  return {
    ...f,
    srel: s,
    on,
    avulso,
    bloqueados,
    clock: (d) => {
      clock = new Date(d);
    },
  };
}
test("check-in e iniciar persistem horários reais, badge vem do vínculo e repetição não consome nem duplica eventos", async (t) => {
  const f = await fixture(t);
  await f.on("pet_chegou", { hora: "09:00", atrasoMinutos: 600 });
  await f.on("atendimento_iniciado", { hora: "09:00", atrasoMinutos: 600 });
  const ag = await f.avulso();
  const atualizar = (status) =>
    f
      .load("backend/services/clientePortal/agenda.js")
      .atualizarOficial(f.ERP, ag, { status }, 1);
  await atualizar("checkin");
  await atualizar("checkin");
  await atualizar("em_andamento");
  await atualizar("em_andamento");
  const row = await f.s.m.Atendimento.findOne({
    where: { agendamento_id: ag.id },
  });
  assert.ok(row.chegada);
  assert.ok(row.checkin.iniciadoEm);
  assert.equal((await ag.reload()).status, "em_andamento");
  const dados = await f
    .load("backend/services/agendaOperacao.js")
    .anexar(f.ERP, 1, [ag.toJSON()]);
  assert.equal(dados[0].planoVinculado, false);
  assert.equal(dados[0].iniciadoEm, row.checkin.iniciadoEm);
  assert.equal(await f.s.m.Consumo.count(), 0);
  await f.srel.automacoes.processar();
  assert.equal(await f.srel.m.Evento.count(), 2);
  const envios = await f.ERP.EnvioAgendado.findAll();
  assert.equal(envios.length, 2);
  for (const e of envios) {
    assert.ok(new Date(e.dataAgendada) <= new Date());
    assert.equal(await f.srel.automacoes.validar(e), true);
  }
  await f.srel.automacoes.processar();
  assert.equal(await f.ERP.EnvioAgendado.count(), 2);
  const { c } = await f.contratar();
  const link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
  const pacote = await f.ERP.Agendamento.findByPk(link.agendamento_id);
  assert.equal(
    (
      await f
        .load("backend/services/agendaOperacao.js")
        .anexar(f.ERP, 1, [pacote.toJSON()])
    )[0].planoVinculado,
    true,
  );
  assert.equal(
    (
      await f
        .load("backend/services/agendaOperacao.js")
        .anexar(f.ERP, 2, [pacote.toJSON()])
    )[0].planoVinculado,
    false,
  );
  assert.equal(
    (
      await f
        .load("backend/services/agendaOperacao.js")
        .anexar(f.ERP, 1, [ag.toJSON()])
    )[0].planoVinculado,
    false,
  ); // Mesmo pet possui plano; avulso não recebe badge.
});
test("automação desativada e falha de comunicação não impedem iniciar; estado não exige etapa nova para concluir", async (t) => {
  const f = await fixture(t),
    ag = await f.avulso(),
    agenda = f.load("backend/services/clientePortal/agenda.js");
  await agenda.atualizarOficial(f.ERP, ag, { status: "em_andamento" }, 1);
  assert.equal(await f.srel.m.Evento.count(), 0);
  assert.equal(ag.status, "em_andamento");
  await agenda.atualizarOficial(f.ERP, ag, { status: "concluido" }, 1);
  assert.equal(ag.status, "concluido");
  const outro = await f.avulso();
  await agenda.atualizarOficial(f.ERP, outro, { status: "concluido" }, 1);
  assert.equal(outro.status, "concluido");
  await assert.rejects(
    () => agenda.atualizarOficial(f.ERP, outro, { status: "em_andamento" }, 1),
    /encerrado/,
  );
});
test("finalizado fica suprimido inclusive em pendências legadas e com WhatsApp desconectado; modelos e histórico permanecem", async (t) => {
  const f = await fixture(t);
  await f.on("atendimento_finalizado");
  await f.on("pacote_finalizado");
  const tpl = await f.ERP.MensagemAutomatica.findOne({
    where: { empresaId: 1, tipo: "atendimento_finalizado" },
  });
  const e = await f.ERP.EnvioAgendado.create({
    empresaId: 1,
    mensagemAutomaticaId: tpl.id,
    telefoneDestino: "5531999990001",
    conteudoFinal: "legado",
    dataAgendada: new Date(),
    status: "pendente",
  });
  assert.equal(
    await f.srel.automacoes.registrar(1, "atendimento_finalizado", 1, "x", {}),
    null,
  );
  let chamadas = 0;
  await f.load("backend/relacionamento/fila.js").processar(f.srel, e, {
    isConectado: () => false,
    enviarMensagem: () => {
      chamadas++;
    },
  });
  assert.equal((await e.reload()).status, "cancelado");
  assert.equal(chamadas, 0);
  assert.equal((await tpl.reload()).ativo, true);
  assert.equal(
    (
      await f.ERP.MensagemAutomatica.findOne({
        where: { empresaId: 1, tipo: "pacote_finalizado" },
      })
    ).ativo,
    true,
  );
});
test("extrato, limite e pacote zerado dependem da baixa real e são únicos por ciclo; renovação usa novo contrato", async (t) => {
  const f = await fixture(t);
  for (const tipo of [
    "extrato_pacote",
    "pacote_proximo_acabar",
    "pacote_finalizado",
    "pacote_renovado",
  ])
    await f.on(tipo, { limiar: 1 });
  // All four visits occur during the same test day; the existing completion-date guard remains active.
  const { c, b } = await f.contratar(1);
  const links = await f.s.m.Vinculo.findAll({ where: { contrato_id: c.id } });
  for (let i = 0; i < 4; i++) {
    await f.ERP.Agendamento.update(
      { dataAgendamento: new Date(f.hoje + "T10:00:00-03:00") },
      { where: { id: links[i].agendamento_id } },
    );
    const r = await f.call(
      1,
      "agendamentos/" + links[i].agendamento_id + "/checkout",
      "POST",
      { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await f.srel.automacoes.processar();
  }
  // 4 banhos consumidos, mas 1 hidratação ainda resta: pacote não está finalizado.
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "extrato_pacote" } }),
    4,
  );
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "pacote_proximo_acabar" } }),
    1,
  );
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "pacote_finalizado" } }),
    0,
  );
  // Renovação mantém o ciclo anterior e gera somente um evento para o novo.
  const inicio = require("../../backend/planosPacotes/validacao").somar(
    c.fim,
    1,
  );
  const r = await f.call(1, "contratos/" + c.id + "/renovar", "POST", {
    ...b,
    chave: crypto.randomUUID(),
    inicio,
    recorrencia: { tipo: "nenhuma" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await f.srel.automacoes.processar();
  await f.srel.automacoes.processar();
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "pacote_renovado" } }),
    1,
  );
  assert.equal(
    (await f.s.m.Contrato.findByPk(r.body.id)).dados.itens[0].consumida,
    0,
  );
});
test("retomada descobre chegada/início persistidos e isolamento impede texto ou conexão de outra empresa", async (t) => {
  const f = await fixture(t);
  await f.on("pet_chegou");
  await f.on("atendimento_iniciado");
  const ag = await f.avulso();
  // Simular operação persistida enquanto o componente de comunicação não estava disponível.
  await f.s.trans(1, async (tx) => {
    await f
      .load("backend/services/agendaOperacao.js")
      .registrar(f.ERP, ag, { status: "checkin" }, tx);
    await ag.update({ status: "checkin" }, { transaction: tx });
  });
  assert.equal(await f.srel.m.Evento.count(), 0);
  await f.srel.automacoes.processar();
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "pet_chegou" } }),
    1,
  );
  await f.srel.automacoes.processar();
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  const envio = await f.ERP.EnvioAgendado.findOne();
  envio.empresaId = 2;
  assert.equal(await f.srel.automacoes.validar(envio), false);
});

test("pacote finalizado somente ao zerar todos os serviços; renovação próxima usa a data do ciclo e hora configurada", async (t) => {
  const f = await fixture(t);
  for (const tipo of ["extrato_pacote", "pacote_finalizado"]) await f.on(tipo);
  const p = await f.call(1, "planos", "POST", {
    ...f.body(),
    itens: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  const c = await f.call(1, "contratos", "POST", {
    chave: crypto.randomUUID(),
    planoId: p.body.id,
    petId: 1,
    clienteId: 1,
    inicio: f.hoje,
    formaPagamento: "Pix",
    recorrencia: {
      tipo: "semanal",
      quantidade: 1,
      hora: "10:00",
      servicoId: "banho-1",
    },
  });
  const link = await f.s.m.Vinculo.findOne({
    where: { contrato_id: c.body.id },
  });
  assert.equal(
    (
      await f.call(
        1,
        "agendamentos/" + link.agendamento_id + "/checkout",
        "POST",
        { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
      )
    ).status,
    200,
  );
  await f.srel.automacoes.processar();
  await f.srel.automacoes.processar();
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "pacote_finalizado" } }),
    1,
  );
  assert.equal(
    await f.srel.m.Evento.count({ where: { tipo: "atendimento_finalizado" } }),
    0,
  );
  // Um segundo contrato com data real de renovação diferente do fim da validade.
  const { c: segundo } = await f.contratar(2);
  await f.on("renovacao_pacote_proxima", { diasAntes: 3, hora: "14:20" }, 2);
  const renovarEm = segundo.dados.proximaRenovacao;
  const dia = require("../../backend/planosPacotes/validacao").somar(
    renovarEm,
    -3,
  );
  f.clock(dia + "T10:00:00-03:00");
  await f.srel.automacoes.processar();
  const eventos = await f.srel.m.Evento.findAll({
    where: { empresa_id: 2, tipo: "renovacao_pacote_proxima" },
  });
  assert.equal(eventos.length, 1);
  const envio = await f.ERP.EnvioAgendado.findByPk(eventos[0].envio_id);
  assert.equal(
    new Date(envio.dataAgendada).toISOString(),
    dia + "T17:20:00.000Z",
  );
  await f.srel.automacoes.processar();
  assert.equal(
    await f.srel.m.Evento.count({
      where: { tipo: "renovacao_pacote_proxima" },
    }),
    1,
  );
  await f.s.m.Contrato.update(
    { estado: "cancelado" },
    { where: { id: segundo.id } },
  );
  assert.equal(await f.srel.automacoes.validar(envio), false);
});
test("erro na integração de mensagens não desfaz a chegada e a descoberta posterior recupera o evento", async (t) => {
  const f = await fixture(t);
  await f.on("pet_chegou");
  const ag = await f.avulso(),
    agenda = f.load("backend/services/clientePortal/agenda.js"),
    original = f.srel.acordar;
  f.srel.acordar = () => {
    throw Error("Comunicação indisponível");
  };
  await agenda.atualizarOficial(f.ERP, ag, { status: "checkin" }, 1);
  assert.equal(ag.status, "checkin");
  await new Promise(setImmediate);
  f.srel.acordar = original;
  await f.srel.automacoes.processar();
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  // Um WhatsApp offline mantém a mensagem pendente e sem tentativas de envio.
  const envio = await f.ERP.EnvioAgendado.findOne();
  await f
    .load("backend/relacionamento/fila.js")
    .processar(f.srel, envio, { isConectado: () => false });
  assert.equal((await envio.reload()).status, "pendente");
  assert.equal(envio.tentativas, 0);
});

test("preparação é aditiva e repetível: mantém valores antigos do ENUM e não altera registros", async () => {
  const preparar =
    require("../../backend/scripts/preparar-atendimento").preparar;
  let tipo =
      "ENUM('agendado','checkin','pronto','concluido','cancelado','legado')",
    alteracoes = 0;
  const db = {
    models: {},
    define: (n) => ({ sync: async () => {} }),
    getQueryInterface: () => ({
      describeTable: async () => ({
        status: { type: tipo, allowNull: false, defaultValue: "agendado" },
      }),
      changeColumn: async (table, coluna, spec) => {
        assert.equal(table, "agendamentos");
        assert.equal(coluna, "status");
        assert.deepEqual(spec.type.values, [
          "agendado",
          "checkin",
          "pronto",
          "concluido",
          "cancelado",
          "legado",
          "em_andamento",
        ]);
        assert.equal(spec.allowNull, false);
        assert.equal(spec.defaultValue, "agendado");
        tipo =
          "ENUM(" + spec.type.values.map((x) => "'" + x + "'").join(",") + ")";
        alteracoes++;
      },
    }),
  };
  await preparar(db);
  await preparar(db);
  assert.equal(alteracoes, 1);
});

test("API da agenda confirma Iniciar, devolve horário e vínculo após nova consulta e bloqueia outra empresa", async (t) => {
  const f = await fixture(t);
  await f.on("atendimento_iniciado");
  const ag = await f.avulso();
  if (!f.ERP.Agendamento.associations.pet)
    f.ERP.Agendamento.belongsTo(f.ERP.Pet, { as: "pet", foreignKey: "petId" });
  f.app.use("/api/agendamentos", f.load("backend/routes/agendamentoRoutes.js"));
  const r = await f.api(1, "/api/agendamentos/" + ag.id + "/status", "PATCH", {
    status: "em_andamento",
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "em_andamento");
  const lido = await f.api(1, "/api/agendamentos/" + ag.id);
  assert.equal(lido.status, 200, JSON.stringify(lido.body));
  assert.equal(lido.body.status, "em_andamento");
  assert.ok(lido.body.iniciadoEm);
  assert.equal(lido.body.planoVinculado, false);
  assert.equal(
    (
      await f.api(2, "/api/agendamentos/" + ag.id + "/status", "PATCH", {
        status: "em_andamento",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.api(1, "/api/agendamentos/" + ag.id + "/status", "PATCH", {
        status: "inventado",
      })
    ).status,
    400,
  );
  assert.equal(await f.s.m.Consumo.count(), 0);
});
