const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { servidor } = require("./http.test.cjs"),
  R = require("../../backend/salesAI/regras");

test("primeira etapa admite zero, demais etapas mantêm espera positiva", () => {
  assert.equal(
    R.sequencia([{ conteudos: [{ texto: "Olá" }] }])[0].aposHoras,
    0,
  );
  assert.equal(
    R.sequencia([{ aposHoras: 24, conteudos: [{ texto: "Olá" }] }])[0]
      .aposHoras,
    24,
  );
  assert.throws(() =>
    R.sequencia([{ aposHoras: -1, conteudos: [{ texto: "Olá" }] }]),
  );
  assert.throws(() =>
    R.sequencia([
      { aposHoras: 0, conteudos: [{ texto: "Olá" }] },
      { aposHoras: 0, conteudos: [{ texto: "Retorno" }] },
    ]),
  );
});

test("Enviar agora antecipa a tarefa de amanhã sem duplicar e o worker envia mantendo os próximos follow-ups", async (t) => {
  const f = await servidor(t),
    l = await f.lead();
  f.setNow("2026-12-28T13:00:00Z");
  const c = await f.campaign(l, {
    sequencia: [
      { aposHoras: 24, conteudos: [{ texto: "Primeira" }] },
      { aposHoras: 48, conteudos: [{ texto: "Segundo contato" }] },
    ],
  });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  const j = await f.m.Followup.findOne();
  assert.equal(j.devido.toISOString(), "2026-12-29T13:00:00.000Z");
  const r = await f.call("campanhas/" + c.id + "/acao", "POST", {
    acao: "enviar_agora",
    confirmar: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.antecipados, 1);
  await j.reload();
  assert.equal(j.devido.toISOString(), f.now().toISOString());
  assert.equal(await f.m.Followup.count(), 1);
  assert.equal(await f.m.Enrollment.count(), 1);
  assert.equal(f.sent.length, 0);
  await f.s.estadoCampanha(c.id, "enviar_agora", true, 1);
  assert.equal(await f.m.Followup.count(), 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].body.text, "Primeira");
  const next = await f.m.Followup.findOne({ where: { estado: "pendente" } });
  assert.equal(next.dados.indice, 1);
  assert.equal(next.devido.toISOString(), "2026-12-30T13:00:00.000Z");
  await assert.rejects(
    () => f.s.estadoCampanha(c.id, "enviar_agora", true, 1),
    /Não há primeiras mensagens/,
  );
  assert.equal(f.sent.length, 1);
  assert.equal(
    (await f.m.Followup.findByPk(next.id)).devido.toISOString(),
    next.devido.toISOString(),
  );
});

test("sem atraso continua respeitando a janela de envio, pausas e confirmação", async (t) => {
  const f = await servidor(t),
    l = await f.lead();
  f.setNow("2026-12-28T22:00:00Z");
  const c = await f.campaign(l, {
    sequencia: [{ aposHoras: 24, conteudos: [{ texto: "Teste" }] }],
  });
  await assert.rejects(
    () => f.s.estadoCampanha(c.id, "enviar_agora", false, 1),
    /Confirme/,
  );
  await f.s.configurar({ ...(await f.s.config()), pausaGeral: true }, 1);
  await assert.rejects(
    () => f.s.estadoCampanha(c.id, "enviar_agora", true, 1),
    /pausa geral/,
  );
  assert.equal(await f.m.Followup.count(), 0);
  await f.s.configurar({ ...(await f.s.config()), pausaGeral: false }, 1);
  await f.s.estadoCampanha(c.id, "enviar_agora", true, 1);
  const j = await f.m.Followup.findOne();
  assert.equal(j.devido.toISOString(), "2026-12-29T11:00:00.000Z");
  await f.s.tick();
  assert.equal(f.sent.length, 0);
});

test("Enviar agora preserva tarefa incerta e conteúdo parcialmente enviado", async (t) => {
  const f = await servidor(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  const j = await f.m.Followup.findOne();
  for (const update of [
    { estado: "incerto" },
    { estado: "pendente", cursor: 1 },
  ]) {
    await j.update(update);
    const before = j.devido.toISOString();
    await assert.rejects(
      () => f.s.estadoCampanha(c.id, "enviar_agora", true, 1),
      /Não há primeiras mensagens/,
    );
    await j.reload();
    assert.equal(j.devido.toISOString(), before);
    assert.equal(j.estado, update.estado);
    assert.equal(await f.m.Followup.count(), 1);
  }
  assert.equal(f.sent.length, 0);
});
