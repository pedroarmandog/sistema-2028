const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  R = require("../../backend/salesAI/regras"),
  { fixture } = require("./fixture.cjs");
test("importação nunca agenda ou envia; descadastro e duplicidades são preservados", async (t) => {
  const f = await fixture(t);
  const l = await f.lead();
  await l.update({ autorizacao: "descadastrado" });
  const b = {
    linhas: [
      ["Outro", "31999990000", "autorizado", "Planilha"],
      ["Duplicado", "31999990000", "autorizado", "Planilha"],
      ["Inválido", "x"],
    ],
    mapa: { nome: 0, telefone: 1, autorizacao: 2, evidencia: 3 },
    atualizar: true,
    confirmar: true,
  };
  const out = await f.s.importar(b);
  assert.equal(out.filter((x) => x.gravado).length, 1);
  assert.ok(out[2].erro);
  await l.reload();
  assert.equal(l.autorizacao, "descadastrado");
  assert.equal(l.pausado, true);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("ativação exige confirmação; worker envia uma vez e agenda a próxima etapa sem IA", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await assert.rejects(() => f.s.estadoCampanha(c.id, "iniciar", false, 1));
  assert.equal(await f.m.Followup.count(), 0);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.match(f.sent[0].body.text, /Lead Teste/);
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(await f.m.Usage.count(), 0);
});
test("resposta cancela a sequência antes de qualquer outro follow-up", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.inbound(l, "Vou avaliar");
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 0);
  await l.reload();
  assert.equal(l.humano, true);
});
test("descadastro, falta de interesse, convertido, pessoal e pausa impedem envio", async (t) => {
  for (const action of [
    "sair",
    "não tenho interesse",
    "convertido",
    "pessoal",
    "pausado",
  ]) {
    const f = await fixture(t),
      l = await f.lead(),
      c = await f.campaign(l);
    await f.s.estadoCampanha(c.id, "iniciar", true, 1);
    if (action === "sair" || action.includes("interesse"))
      await f.inbound(l, action);
    else
      await l.update(
        action === "convertido" ? { etapa: action } : { [action]: true },
      );
    f.advance(3600000);
    await f.s.tick();
    assert.equal(f.sent.length, 0, action);
  }
});
test("mensagem enviada no celular assume atendimento e cancela IA/follow-ups", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.inbound(l, "Eu já estou atendendo", "cell-id", true);
  await l.reload();
  assert.equal(l.pausado, true);
  assert.equal(l.modo, "manual");
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 0);
});
test("histórico antigo nunca dispara IA nem cancela sequência atual; grupos não viram leads automaticamente", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.receber({
    jid: l.telefone + "@s.whatsapp.net",
    id: "old",
    data: new Date("2025-01-01"),
    texto: "Olá",
    historico: true,
    fromMe: false,
  });
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 1);
  assert.equal(await f.m.Lead.count(), 1);
  assert.equal(f.sent.length, 0);
});
test("janela, limite diário e desconexão seguram os envios sem descartar a tarefa", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  f.wa.state = () => ({ status: "desconectado" });
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  f.wa.state = () => ({ status: "conectado" });
  await f.s.configurar({ ...(await f.s.config()), pausaGeral: true }, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 1);
});
test("período de inatividade reagenda atrasadas em vez de disparar acúmulo", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(7200000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  const j = await f.m.Followup.findOne();
  assert.ok(new Date(j.devido) > f.now());
});
test("recuperação de crash marca envio reservado como incerto e nunca reenvia automaticamente", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  const j = await f.m.Followup.findOne();
  await j.update({ estado: "enviando" });
  await f.m.Message.create({
    id: "crash",
    chave: "crash",
    estado: "reservado",
    direcao: "saida",
    leadId: l.id,
    dados: {},
  });
  await f.s.recuperar();
  await j.reload();
  assert.equal(j.estado, "incerto");
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
});
test("variáveis ausentes bloqueiam envio, com alternativa configurável", () => {
  assert.equal(R.variaveis("Olá, {{nome}}!", {}, R.defaults), "Olá, tudo bem!");
  assert.throws(
    () => R.variaveis("Empresa: {{empresa}}", {}, R.defaults),
    /sem valor/,
  );
  assert.equal(
    R.variaveis(
      "Oi {{nome}}",
      {},
      { ...R.defaults, alternativas: { nome: "tudo bem" } },
    ),
    "Oi tudo bem",
  );
  assert.throws(() => R.variaveis("{{inválida}}", {}, R.defaults));
  assert.equal(R.telefone("(31) 99999-0000"), "5531999990000");
  assert.throws(() => R.telefone("123"));
});
test("limites de sequência e janelas comerciais são validados", () => {
  assert.throws(() => R.sequencia([]));
  assert.equal(
    R.sequencia([{ aposHoras: 0, conteudos: [{ texto: "a" }] }])[0].aposHoras,
    0,
  );
  assert.throws(() =>
    R.sequencia([
      { aposHoras: 0, conteudos: [{ texto: "a" }] },
      { aposHoras: 0, conteudos: [{ texto: "b" }] },
    ]),
  );
  assert.throws(() => R.validarConfig({ ...R.defaults, dias: [] }));
  assert.equal(
    R.permitido(new Date("2026-12-27T13:00:00Z"), R.defaults),
    false,
  );
});
test("falha de envio não interfere no WhatsApp de clientes; tarefa incerta não é repetida", async (t) => {
  const f = await fixture(t, {
      waOptions: {
        enviar: async () => {
          throw Error("offline");
        },
      },
    }),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  const j = await f.m.Followup.findOne();
  assert.equal(j.estado, "incerto");
  assert.equal(await f.m.Message.count({ where: { estado: "incerto" } }), 1);
  f.advance(60000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
});
test("mídias privadas persistentes respeitam tamanho e formato e não usam tabela do ERP", async (t) => {
  const f = await fixture(t);
  await assert.rejects(
    () => f.s.midias.salvar(Buffer.from("script"), "x.html", "teste"),
    /Use JPG/,
  );
  await assert.rejects(
    () => f.s.midias.salvar(Buffer.alloc(9 * 1048576), "big", "teste"),
    /limite/,
  );
  const pdf = Buffer.from("%PDF-1.5\nFake testing content\n%%EOF");
  const media = await f.s.midias.salvar(pdf, "teste.pdf", "teste");
  assert.ok(media.chave.startsWith("sales-ai/privado/"));
  assert.equal(
    (await f.s.midias.ler(media.id)).bytes.toString(),
    pdf.toString(),
  );
  await f.s.midias.excluir(media);
  assert.equal(f.objects.size, 0);
  assert.equal(await f.m.Media.count(), 0);
});
test("simultaneidade local não duplica o envio", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await Promise.all([f.s.tick(), f.s.tick()]);
  assert.equal(f.sent.length, 1);
});
test("pausar e retomar preservam tarefa pendente sem envio durante a pausa", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.estadoCampanha(c.id, "pausar", false, 1);
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count({ where: { estado: "pendente" } }), 1);
  await f.s.estadoCampanha(c.id, "retomar", true, 1);
  f.advance(60000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
});
test("editar campanha pausada exige retomada explícita e usa a nova sequência", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.estadoCampanha(c.id, "pausar", false, 1);
  await c.reload();
  await f.s.salvarCampanha(
    {
      ...c.toJSON(),
      dados: {
        ...c.dados,
        sequencia: [
          {
            aposHoras: 1,
            conteudos: [{ texto: "Conteúdo revisado", intervaloSegundos: 30 }],
          },
        ],
      },
    },
    c.id,
  );
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  await f.s.estadoCampanha(c.id, "retomar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].body.text, "Conteúdo revisado");
});
test("condição de etapa interrompe apenas a sequência incompatível", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    c = await f.campaign(l, {
      sequencia: [
        {
          aposHoras: 1,
          etapas: ["negociacao"],
          conteudos: [{ texto: "Negociação", intervaloSegundos: 30 }],
        },
      ],
    });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count({ where: { estado: "cancelado" } }), 1);
});
test("limite diário conta contatos distintos; impedir o próximo contato não elimina o pendente", async (t) => {
  const f = await fixture(t),
    l = await f.lead(),
    l2 = await f.s.salvarLead({
      nome: "Segundo lead",
      empresa: "Segunda loja",
      telefone: "31999990001",
      autorizacao: "autorizado",
      evidencia: "fictícia",
      pausado: false,
    });
  await f.s.configurar({ ...(await f.s.config()), limiteDiario: 1 }, 1);
  const c = await f.campaign(l, { publico: [l.id, l2.id], limiteDiario: 1 });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  f.advance(60000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.ok(
    await f.m.Followup.count({ where: { leadId: l2.id, estado: "pendente" } }),
  );
});
test("simulador planeja datas reais, cancela por resposta e não depende da franquia de IA", async (t) => {
  const f = await fixture(t),
    sim = require("../../backend/salesAI/simulador").simular,
    cfg = await f.s.config(),
    sequencia = [
      { aposHoras: 1, conteudos: [{ texto: "Olá {{nome}}" }] },
      { aposHoras: 2, conteudos: [{ texto: "Segundo retorno" }] },
    ];
  const livre = sim({ sequencia, franquiaEsgotada: true }, cfg, f.now());
  assert.equal(
    livre.eventos.filter((x) => x.estado === "seria_enviado").length,
    2,
  );
  const parou = sim(
    { sequencia, respostaAposHoras: 2, franquiaEsgotada: true },
    cfg,
    f.now(),
  );
  assert.equal(parou.eventos[0].estado, "seria_enviado");
  assert.equal(parou.eventos[1].estado, "cancelado_por_resposta");
  assert.equal(parou.atendimento, "humano");
  assert.equal(f.sent.length, 0);
});
