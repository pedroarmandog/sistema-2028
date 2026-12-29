const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { servidor } = require("./http.test.cjs");

test("mensagem padrão ativa campanha com lead importado sem nome e repete ativação sem duplicar tarefa", async (t) => {
  const f = await servidor(t);
  const cv = await f.s.conversa({ jid: "5531987770001@s.whatsapp.net" });
  const [l] = await f.s.importarConversa([cv.id], 1);
  const c = await f.campaign(l, {
    sequencia: [
      {
        aposHoras: 1,
        conteudos: [{ texto: "Olá, {{nome}}! Conseguiu avaliar o PetHub?" }],
      },
    ],
  });
  const first = await f.call("campanhas/" + c.id + "/acao", "POST", {
    acao: "iniciar",
    confirmar: true,
  });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(
    (
      await f.call("campanhas/" + c.id + "/acao", "POST", {
        acao: "iniciar",
        confirmar: true,
      })
    ).status,
    200,
  );
  assert.equal(await f.m.Followup.count(), 1);
  assert.equal(await f.m.Enrollment.count(), 1);
  assert.equal(f.sent.length, 0);
});

test("erro ao criar tarefas desfaz toda a ativação, e tentar novamente funciona", async (t) => {
  const f = await servidor(t),
    l = await f.lead(),
    c = await f.campaign(l);
  f.m.Followup.addHook("beforeCreate", "falha-ativacao", () => {
    throw Error("falha simulada");
  });
  await assert.rejects(
    () => f.s.estadoCampanha(c.id, "iniciar", true, 1),
    /falha simulada/,
  );
  assert.equal((await f.m.Campaign.findByPk(c.id)).estado, "rascunho");
  assert.equal(await f.m.Enrollment.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
  f.m.Followup.removeHook("beforeCreate", "falha-ativacao");
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  assert.equal(await f.m.Followup.count(), 1);
  assert.equal(f.sent.length, 0);
});

test("iniciar repara ativação antiga incompleta sem repetir tarefas existentes, concluídas ou incertas", async (t) => {
  const f = await servidor(t),
    l = await f.lead(),
    c = await f.campaign(l);
  await c.update({ estado: "ativa" });
  await f.m.Enrollment.create({
    id: "vinculo-antigo",
    campaignId: c.id,
    leadId: l.id,
    estado: "ativo",
    revisao: l.revisao,
    dados: {},
  });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  const j = await f.m.Followup.findOne();
  assert.ok(j);
  for (const estado of ["pendente", "concluido", "incerto"]) {
    await j.update({ estado });
    await f.s.estadoCampanha(c.id, "iniciar", true, 1);
    assert.equal(await f.m.Followup.count(), 1);
    assert.equal((await f.m.Followup.findByPk(j.id)).estado, estado);
  }
  assert.equal(f.sent.length, 0);
});

test("erro num segundo lead desfaz as tarefas do primeiro e preserva o estado anterior", async (t) => {
  const f = await servidor(t),
    l = await f.lead();
  const l2 = await f.s.salvarLead({
    telefone: "31977770002",
    nome: "Segundo",
    empresa: "Pet",
    autorizacao: "autorizado",
    evidencia: "Fictícia",
    pausado: false,
  });
  const c = await f.campaign(l, { publico: [l.id, l2.id] });
  let created = 0;
  f.m.Followup.addHook("beforeCreate", "falha-segundo", () => {
    if (++created === 2) throw Error("Falha no segundo");
  });
  await assert.rejects(
    () => f.s.estadoCampanha(c.id, "iniciar", true, 1),
    /Falha no segundo/,
  );
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(await f.m.Enrollment.count(), 0);
  assert.equal((await f.m.Campaign.findByPk(c.id)).estado, "rascunho");
  assert.equal((await f.m.Lead.findByPk(l.id)).proximoFollowup, null);
  assert.equal(f.sent.length, 0);
});

test("variável obrigatória sem alternativa identifica o lead e não ativa a campanha", async (t) => {
  const f = await servidor(t);
  const cv = await f.s.conversa({ jid: "5531987770001@s.whatsapp.net" });
  const [l] = await f.s.importarConversa([cv.id], 1);
  const c = await f.campaign(l);
  const r = await f.call("campanhas/" + c.id + "/acao", "POST", {
    acao: "iniciar",
    confirmar: true,
  });
  assert.equal(r.status, 400);
  assert.match(
    r.body.erro,
    /Variável sem valor: empresa.*Lead:.*Configurações/,
  );
  assert.equal((await f.m.Campaign.findByPk(c.id)).estado, "rascunho");
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
