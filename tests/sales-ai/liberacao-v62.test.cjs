"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { fixture } = require("./fixture.cjs"),
  { servidor } = require("./http.test.cjs");
const seq = [{ aposHoras: 0, conteudos: [{ texto: "Olá, {{nome}}" }] }];
async function legado(f, n, extra = {}) {
  const l = await f.m.Lead.create({
    id: crypto.randomUUID(),
    nome: "Legado " + n,
    telefone: String(5531980000000 + n),
    origem: "Planilha antiga",
    autorizacao: "pendente",
    pausado: true,
    modo: "manual",
    revisao: 0,
    ...extra,
  });
  const c = await f.s.conversa({ jid: l.telefone + "@s.whatsapp.net" });
  await c.update({ leadId: l.id });
  await l.reload();
  return l;
}
test("CSV com apenas nome e telefone fica disponível e cria/inicia campanha sem autorizar lead por lead", async (t) => {
  const f = await servidor(t),
    body = {
      linhas: [
        ["Pet A", "31988880001"],
        ["Pet B", "31988880002"],
      ],
      mapa: { nome: 0, telefone: 1 },
      atualizar: false,
    };
  let r = await f.call("importacao/previa", "POST", body);
  assert.equal(r.status, 200);
  assert.ok(r.body.every((x) => x.dados.autorizacao === "autorizado"));
  assert.equal(await f.m.Lead.count(), 0);
  r = await f.call("importacao/confirmar", "POST", {
    ...body,
    confirmar: true,
    admin: 999,
  });
  assert.equal(r.status, 200);
  assert.ok(r.body.every((x) => x.gravado));
  const rows = await f.m.Lead.findAll();
  assert.ok(rows.every((l) => l.autorizacao === "autorizado" && !l.pausado));
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count(), 0);
  const log = await f.m.Log.findOne({ where: { evento: "importacao" } });
  assert.equal(
    log.dados.admin,
    1,
    "Auditoria vem do administrador autenticado",
  );
  const c = await f.s.salvarCampanha({
    nome: "Sem aprovação manual",
    dados: {
      publico: rows.map((l) => l.id),
      sequencia: seq,
      intervaloEnvioSegundos: 1,
    },
  });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  f.advance(1000);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
});
test("Conversa importada e cadastro manual já ficam disponíveis, sem evidência obrigatória e sem envio automático", async (t) => {
  const f = await servidor(t);
  let r = await f.call("leads", "POST", {
    nome: "Cadastro simples",
    telefone: "31988881111",
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.autorizacao, "autorizado");
  assert.equal(r.body.pausado, false);
  r = await f.call("leads", "POST", {
    nome: "Cliente legado compatível",
    telefone: "31988881112",
    autorizacao: "pendente",
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.autorizacao, "autorizado");
  const cv = await f.s.conversa({
    jid: "5531988881113@s.whatsapp.net",
    nome: "Conversa",
  });
  r = await f.call("conversas/importar", "POST", { ids: [cv.id] });
  assert.equal(r.status, 200);
  assert.equal(r.body[0].autorizacao, "autorizado");
  assert.equal(r.body[0].pausado, false);
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Campaign.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
});
test("Migração de pendentes libera cadastros intocados, preserva pausas reais, dados, descadastro e execuções existentes", async (t) => {
  const f = await fixture(t),
    ok = await legado(f, 1, {
      historico: "Histórico que deve ficar",
      observacoes: "Notas",
      evidencia: "Registro prévio",
    }),
    editado = await legado(f, 2, { revisao: 2 }),
    respondeu = await legado(f, 3, { ultimaEntrada: f.now(), revisao: 1 }),
    pessoal = await legado(f, 4, { pessoal: true }),
    optout = await legado(f, 5, { autorizacao: "descadastrado" }),
    encerrado = await legado(f, 6, { etapa: "convertido" }),
    vinculado = await legado(f, 7);
  await f.m.Enrollment.create({
    id: crypto.randomUUID(),
    leadId: vinculado.id,
    campaignId: "campanha-antiga",
    estado: "interrompido",
    dados: { preservar: true },
  });
  const before = ok.toJSON(),
    cfg = await f.s.config();
  await f.s.chaveGroq("chave-apenas-teste");
  const secrets = await f.s.segredos();
  const r = await f.s.liberarPendentesAnteriores();
  assert.deepEqual(r, { liberados: 4, despausados: 1 });
  await ok.reload();
  assert.equal(ok.id, before.id);
  assert.equal(ok.autorizacao, "autorizado");
  assert.equal(ok.pausado, false);
  assert.equal(ok.historico, before.historico);
  assert.equal(ok.observacoes, before.observacoes);
  assert.equal(ok.evidencia, before.evidencia);
  for (const l of [editado, respondeu, vinculado]) {
    const revisaoAnterior = l.revisao;
    await l.reload();
    assert.equal(l.revisao, revisaoAnterior);
    assert.equal(l.autorizacao, "autorizado");
    assert.equal(l.pausado, true);
  }
  for (const l of [pessoal, optout, encerrado]) {
    const prior = l.toJSON();
    await l.reload();
    assert.deepEqual(l.toJSON(), prior);
  }
  assert.deepEqual(await f.s.config(), cfg);
  assert.deepEqual(await f.s.segredos(), secrets);
  assert.equal(await f.m.Enrollment.count(), 1);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
  await f.s.assumir(ok.id);
  assert.deepEqual(await f.s.liberarPendentesAnteriores(), {
    liberados: 0,
    despausados: 0,
  });
  await ok.reload();
  assert.equal(ok.pausado, true);
  assert.equal(
    await f.m.Log.count({ where: { evento: "liberacao_leads_v62" } }),
    1,
  );
});
test("Inicialização corrige planilhas pendentes mesmo quando a correção antiga de conversas já foi executada", async (t) => {
  const timer = {
    setTimeout() {
      return { unref() {} };
    },
    clearTimeout() {},
  };
  const f = await fixture(t, { workerTimers: timer }),
    l = await legado(f, 8, { origem: "" });
  await f.m.Settings.create({
    id: "liberacao_importados_v52",
    dados: { concluida: true },
  });
  await f.s.iniciar();
  f.cleanup.push(() => f.s.parar());
  await l.reload();
  assert.equal(l.autorizacao, "autorizado");
  assert.equal(l.pausado, false);
  assert.equal(await f.m.Campaign.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("Falha na migração faz rollback e a correção pode ser repetida sem duplicar registros", async (t) => {
  const f = await fixture(t),
    l = await legado(f, 9);
  f.m.Log.addHook("beforeCreate", "falha-v62", (r) => {
    if (r.evento === "liberacao_leads_v62") throw Error("Falha fictícia");
  });
  await assert.rejects(
    () => f.s.liberarPendentesAnteriores(),
    /Falha fictícia/,
  );
  await l.reload();
  assert.equal(l.autorizacao, "pendente");
  assert.equal(l.pausado, true);
  assert.equal(await f.m.Settings.findByPk("liberacao_leads_v62"), null);
  f.m.Log.removeHook("beforeCreate", "falha-v62");
  assert.deepEqual(await f.s.liberarPendentesAnteriores(), {
    liberados: 1,
    despausados: 1,
  });
  assert.equal(await f.m.Lead.count(), 1);
  assert.equal(f.sent.length, 0);
});
test("Reimportar não reautoriza descadastro nem remove pausa manual, contato pessoal ou modo de atendimento", async (t) => {
  const f = await fixture(t),
    a = await f.s.salvarLead({
      nome: "Bloqueado",
      telefone: "31988882221",
      autorizacao: "descadastrado",
    }),
    b = await f.s.salvarLead({
      nome: "Pausa manual",
      telefone: "31988882222",
      pausado: true,
      modo: "automatico",
    }),
    c = await f.s.salvarLead({
      nome: "Pessoal",
      telefone: "31988882223",
      pessoal: true,
    });
  const result = await f.s.importar({
    linhas: [
      ["Atualizado A", a.telefone],
      ["Atualizado B", b.telefone],
      ["Atualizado C", c.telefone],
    ],
    mapa: { nome: 0, telefone: 1 },
    atualizar: true,
    confirmar: true,
    admin: 1,
  });
  assert.ok(result.every((x) => x.gravado));
  await a.reload();
  await b.reload();
  await c.reload();
  assert.equal(a.autorizacao, "descadastrado");
  assert.equal(a.pausado, true);
  assert.equal(b.pausado, true);
  assert.equal(b.modo, "automatico");
  assert.equal(c.pessoal, true);
  assert.equal(f.sent.length, 0);
  await assert.rejects(
    () => f.s.salvarLead({ autorizacao: "autorizado" }, a.id, 1),
    /Descadastro preservado/,
  );
});
test("Pendência legada sem pausa não é uma barreira para campanha; pedido de sair continua cancelando disparos", async (t) => {
  const f = await fixture(t),
    l = await legado(f, 10, { pausado: false }),
    c = await f.campaign(l, { sequencia: seq });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  await f.inbound(l, "Sair");
  await l.reload();
  assert.equal(l.autorizacao, "descadastrado");
  assert.equal(l.pausado, true);
  f.advance(86400000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
});

test("Primeira inicialização unificada não executa a liberação antiga por cima de registros com atividade", async (t) => {
  const timers = {
    setTimeout() {
      return { unref() {} };
    },
    clearTimeout() {},
  };
  const f = await fixture(t, { workerTimers: timers }),
    l = await legado(f, 11, {
      origem: "Conversa WhatsApp",
      ultimoContato: f.now(),
      evidencia: "Registro que deve ser preservado",
    }),
    p = await legado(f, 12, { origem: "Conversa WhatsApp" });
  await f.s.iniciar();
  f.cleanup.push(() => f.s.parar());
  await l.reload();
  await p.reload();
  assert.equal(l.pausado, true);
  assert.equal(l.revisao, 0);
  assert.equal(l.evidencia, "Registro que deve ser preservado");
  assert.equal(p.autorizacao, "autorizado");
  assert.equal(p.pausado, false);
  assert.equal(f.sent.length, 0);
});
