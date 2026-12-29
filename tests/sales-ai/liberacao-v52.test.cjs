const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs"),
  { servidor } = require("./http.test.cjs");

test("conversa importada por HTTP fica autorizada e sem pausa, com auditoria do administrador e sem iniciar campanha", async (t) => {
  const f = await servidor(t);
  const c = await f.s.conversa({
    jid: "5531988880001@s.whatsapp.net",
    nome: "Negociação",
  });
  const result = await f.call("conversas/importar", "POST", { ids: [c.id] });
  assert.equal(result.status, 200);
  const l = result.body[0];
  assert.equal(l.autorizacao, "autorizado");
  assert.equal(l.pausado, false);
  assert.equal(l.modo, "manual");
  assert.match(l.evidencia, /Liberação operacional automática/);
  const log = await f.m.Log.findOne({
    where: { evento: "lead_salvo", referencia: l.id },
  });
  assert.equal(log.dados.admin, 1);
  assert.equal(await f.m.Enrollment.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
  const campaign = await f.campaign(l, {
    sequencia: [
      {
        aposHoras: 1,
        conteudos: [{ texto: "Olá {{nome}}", intervaloSegundos: 30 }],
      },
    ],
  });
  await f.s.estadoCampanha(campaign.id, "iniciar", true, 1);
  assert.equal(await f.m.Enrollment.count(), 1);
  assert.equal(f.sent.length, 0);
});

test("inicialização libera os importados antigos intocados uma vez e preserva cadastro, histórico, segredos e restrições", async (t) => {
  const f = await fixture(t);
  await f.s.chaveGroq("segredo-ficticio");
  const cfg = await f.s.config(),
    secrets = await f.s.segredos();
  const make = async (i, extra = {}) => {
    const row = await f.s.salvarLead({
      telefone: "+" + (5531988880000 + i),
      nome: "Legado " + i,
      origem: "Conversa WhatsApp",
      pausado: true,
      ...extra,
    });
    // Reproduz o cadastro histórico no banco; a API atual não cria mais pendências.
    await row.update({ autorizacao: extra.autorizacao || "pendente" });
    return row;
  };
  const ok = await make(1);
  const opted = await make(2, { autorizacao: "descadastrado" });
  const pessoal = await make(3, { pessoal: true });
  const revisado = await make(4);
  await f.s.assumir(revisado.id);
  const convertido = await make(5, { etapa: "convertido" });
  const manual = await make(6, { origem: "Cadastro manual" });
  const autorizado = await make(7, {
    autorizacao: "autorizado",
    evidencia: "Registro anterior",
  });
  const respondeu = await make(8);
  await f.inbound(respondeu, "Vou avaliar");
  const msg = await f.m.Message.findOne();
  await f.s.liberarImportadosAnteriores();
  await ok.reload();
  assert.equal(ok.autorizacao, "autorizado");
  assert.equal(ok.pausado, false);
  assert.equal(ok.nome, "Legado 1");
  assert.equal(ok.revisao, 1);
  assert.deepEqual(await f.s.config(), cfg);
  assert.deepEqual(await f.s.segredos(), secrets);
  assert.equal((await f.m.Message.findByPk(msg.id)).texto, "Vou avaliar");
  for (const row of [
    opted,
    pessoal,
    revisado,
    convertido,
    manual,
    autorizado,
    respondeu,
  ]) {
    const before = row.toJSON();
    const after = (await f.m.Lead.findByPk(row.id)).toJSON();
    // Alguns objetos foram alterados por assumir/responder; comparar com seus estados reais.
    assert.equal(after.pausado, true);
    if (row.id === opted.id) assert.equal(after.autorizacao, "descadastrado");
    else if (row.id === autorizado.id)
      assert.equal(after.autorizacao, "autorizado");
    else assert.equal(after.autorizacao, "pendente");
    assert.equal(after.nome, before.nome);
  }
  const marco = await f.m.Settings.findByPk("liberacao_importados_v52");
  assert.equal(marco.dados.quantidade, 1);
  assert.equal(marco.dados.concluida, true);
  await f.s.assumir(ok.id);
  assert.equal(await f.s.liberarImportadosAnteriores(), 0);
  assert.equal((await f.m.Lead.findByPk(ok.id)).pausado, true);
  assert.equal(
    await f.m.Log.count({ where: { evento: "liberacao_importados_v52" } }),
    1,
  );
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});

test("reimportar contato existente não libera descadastro, contato pessoal ou pausa manual", async (t) => {
  const f = await fixture(t);
  const l = await f.lead();
  const c = await f.m.Conversation.findOne({ where: { leadId: l.id } });
  for (const update of [
    { autorizacao: "descadastrado", pausado: true },
    { autorizacao: "autorizado", pessoal: true, pausado: true },
    { pessoal: false, pausado: true },
  ]) {
    await l.update(update);
    await l.reload();
    const before = l.toJSON();
    assert.deepEqual(await f.s.importarConversa([c.id], 1), []);
    await l.reload();
    assert.deepEqual(l.toJSON(), before);
  }
  assert.equal(f.sent.length, 0);
});

test("falha durante a atualização dos antigos desfaz a liberação e permite repetir sem perder dados", async (t) => {
  const f = await fixture(t);
  const l = await f.s.salvarLead({
    telefone: "31988880001",
    origem: "Conversa WhatsApp",
    autorizacao: "pendente",
    pausado: true,
  });
  await l.update({ autorizacao: "pendente" });
  f.m.Log.addHook("beforeCreate", "falha-migracao", (log) => {
    if (log.evento === "liberacao_importados_v52")
      throw Error("Falha simulada no registro da atualização");
  });
  await assert.rejects(
    () => f.s.liberarImportadosAnteriores(),
    /Falha simulada/,
  );
  await l.reload();
  assert.equal(l.autorizacao, "pendente");
  assert.equal(l.pausado, true);
  assert.equal(await f.m.Settings.findByPk("liberacao_importados_v52"), null);
  f.m.Log.removeHook("beforeCreate", "falha-migracao");
  assert.equal(await f.s.liberarImportadosAnteriores(), 1);
  await l.reload();
  assert.equal(l.autorizacao, "autorizado");
  assert.equal(l.pausado, false);
  assert.equal(f.sent.length, 0);
});
