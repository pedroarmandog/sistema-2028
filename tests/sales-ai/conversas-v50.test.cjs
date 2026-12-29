const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  I = require("../../backend/salesAI/identidade"),
  { fixture } = require("./fixture.cjs"),
  { servidor } = require("./http.test.cjs");
test("LID permanece opaco; grupos e broadcasts não são conversas individuais", () => {
  assert.equal(I.pn("1234567890123@lid"), null);
  assert.equal(I.jid("1234567890123:4@lid"), "1234567890123@lid");
  assert.equal(I.jid("123@g.us"), null);
  assert.equal(I.jid("status@broadcast"), null);
  assert.equal(
    I.pn("12025550123@s.whatsapp.net"),
    "12025550123@s.whatsapp.net",
  );
});
test("conversa só com LID é guardada e não pode virar telefone ou campanha automaticamente", async (t) => {
  const f = await fixture(t),
    c = await f.s.conversa({
      jid: "111222333444555@lid",
      nome: "Contato aguardando identificação",
    });
  assert.equal(await f.m.Conversation.count(), 1);
  assert.equal(c.jid, "111222333444555@lid");
  await assert.rejects(
    () => f.s.importarConversa([c.id]),
    /ainda não informou o telefone/,
  );
  assert.equal(await f.m.Lead.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("mapeamento tardio de LID unifica cadastro e preserva mensagens sem disparar IA", async (t) => {
  const f = await fixture(t),
    lid = "111222333444555@lid",
    pn = "5531999990000@s.whatsapp.net";
  await f.s.receber({
    jid: lid,
    nome: "Nome antigo",
    id: "history-1",
    texto: "Negociação antiga",
    data: f.now(),
    historico: true,
  });
  const pendente = await f.m.Conversation.findOne();
  const lead = await f.lead();
  const result = await f.s.conversa({
    jid: pn,
    telefoneJid: pn,
    aliases: [lid, pn],
    nome: "Nome salvo no WhatsApp",
    nomeFonte: "contato",
  });
  assert.equal(await f.m.Conversation.count(), 1);
  assert.equal(result.jid, pn);
  assert.equal(result.leadId, lead.id);
  assert.ok(result.dados.aliases.includes(lid));
  const msg = await f.m.Message.findOne();
  assert.equal(msg.conversationId, result.id);
  assert.equal(msg.leadId, lead.id);
  assert.equal(msg.texto, "Negociação antiga");
  await f.s.receber({
    jid: pn,
    aliases: [lid, pn],
    telefoneJid: pn,
    nome: "Push name",
    id: "history-1",
    texto: "Mesmo conteúdo",
    data: f.now(),
    historico: true,
  });
  assert.equal(await f.m.Message.count(), 1);
  assert.equal(
    (await f.m.Conversation.findByPk(result.id)).nome,
    "Nome salvo no WhatsApp",
  );
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("nome atualizado chega sem recriar conversa e contato isolado não cria conversa falsa", async (t) => {
  const f = await fixture(t),
    pn = "5531999990000@s.whatsapp.net";
  assert.equal(
    await f.s.conversa({
      jid: pn,
      nome: "Só agenda telefônica",
      somenteExistente: true,
    }),
    null,
  );
  const c = await f.s.conversa({ jid: pn });
  await f.s.conversa({
    jid: pn,
    nome: "Pet Shop conhecido",
    nomeFonte: "contato",
    somenteExistente: true,
  });
  assert.equal(
    (await f.m.Conversation.findByPk(c.id)).nome,
    "Pet Shop conhecido",
  );
  assert.equal(await f.m.Conversation.count(), 1);
});
test("importação de conversa nativa cria lead liberado sem planilha nem disparo", async (t) => {
  const f = await fixture(t),
    c = await f.s.conversa({
      jid: "5531999990000@s.whatsapp.net",
      nome: "Pet Shop",
    });
  const list = await f.s.importarConversa([c.id]);
  assert.equal(list.length, 1);
  assert.equal(list[0].autorizacao, "autorizado");
  assert.equal(list[0].pausado, false);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("telefone internacional confirmado pelo WhatsApp é preservado na importação e edição", async (t) => {
  const f = await fixture(t),
    c = await f.s.conversa({
      jid: "12025550123@s.whatsapp.net",
      nome: "International",
    }),
    [l] = await f.s.importarConversa([c.id]);
  assert.equal(l.telefone, "12025550123");
  const edit = await f.s.salvarLead(
    { telefone: l.telefone, nome: "Editado" },
    l.id,
    1,
  );
  assert.equal(edit.telefone, "12025550123");
});
test("status de sincronização persiste separado da configuração e dos segredos", async (t) => {
  const f = await fixture(t);
  await f.s.chaveGroq("ficticia-protegida");
  const antes = await f.s.config();
  await f.s.atualizarSincronizacao({
    estado: "lote_recebido",
    progresso: 100,
    conversasRecebidas: 2,
  });
  assert.deepEqual(await f.s.config(), antes);
  assert.equal((await f.s.segredos()).groqKey, "ficticia-protegida");
  const st = await f.s.sincronizacao();
  assert.equal(st.estado, "lote_recebido");
  assert.equal(st.progresso, 100);
});
test("API pagina todas as conversas e informa telefone indisponível sem vazar envelopes de mensagens", async (t) => {
  const f = await servidor(t);
  await f.m.Conversation.bulkCreate(
    Array.from({ length: 205 }, (_, i) => ({
      id: "chat-" + String(i).padStart(3, "0"),
      jid: String(5531999990000 + i) + "@s.whatsapp.net",
      nome: "Conversa " + i,
      dados: {},
    })),
  );
  const a = await f.call("conversas?paginado=1&limite=100&offset=100");
  assert.equal(a.status, 200);
  assert.equal(a.body.count, 205);
  assert.equal(a.body.rows.length, 100);
  assert.equal(a.body.rows[0].id, "chat-100");
  assert.equal(a.body.rows[0].telefoneDisponivel, true);
  const lid = await f.s.conversa({
    jid: "111222333@lid",
    nome: "Sem telefone",
  });
  const b = await f.call("conversas?paginado=1&busca=Sem");
  assert.equal(b.body.rows[0].id, lid.id);
  assert.equal(b.body.rows[0].telefoneDisponivel, false);
  assert.equal(b.body.rows[0].telefone, null);
  assert.equal((await f.call("sincronizacao")).body.conversasRegistradas, 206);
  assert.equal(
    (await f.call("sincronizacao", "GET", undefined, "")).status,
    401,
  );
});
