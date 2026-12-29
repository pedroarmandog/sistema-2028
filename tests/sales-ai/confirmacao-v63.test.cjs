"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const { fixture } = require("./fixture.cjs"),
  { criarServico } = require("../../backend/salesAI/servico"),
  { criarWhatsapp } = require("../../backend/salesAI/whatsapp"),
  { cofre } = require("../../backend/salesAI/segredos");
const sequencia = [
  { aposHoras: 0, conteudos: [{ texto: "Mensagem fictícia de teste" }] },
];
async function campanha(f, n = 1, extra = {}) {
  const p = [];
  for (let i = 0; i < n; i++)
    p.push(
      await f.s.salvarLead({
        nome: "Teste " + i,
        telefone: String(31980000000 + i),
      }),
    );
  const c = await f.campaign(p[0], {
    publico: p.map((l) => l.id),
    sequencia,
    intervaloEnvioSegundos: 1,
    ...extra,
  });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  return { c, p };
}
async function drenar(f, n) {
  for (let i = 0; i < n; i++) {
    await f.s.tick();
    f.advance(1000);
  }
}
const chave = (msg) => ({
  id: msg.chave.split(":").at(-1),
  remoteJid: msg.chave.split(":")[1],
  fromMe: true,
});
const wait = async (fn) => {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw Error("Evento não processado");
};

test("campanha usa 100 contatos/dia mesmo com limite global 20; só o contato 101 aguarda amanhã", async (t) => {
  const f = await fixture(t);
  await f.s.configurar(
    { ...(await f.s.config()), limiteDiario: 20, limiteMensagens: 20 },
    1,
  );
  const { c } = await campanha(f, 101, { limiteDiario: 100 });
  await drenar(f, 101);
  assert.equal(f.sent.length, 100);
  const pending = await f.m.Followup.findAll({
    where: { campaignId: c.id, estado: "pendente" },
  });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].dados.motivoEspera, "limite_diario_campanha");
  assert.ok(pending[0].devido > f.now());
});
test("conteúdos do mesmo contato e campanhas diferentes não consomem a cota umas das outras", async (t) => {
  const f = await fixture(t);
  await f.s.configurar(
    { ...(await f.s.config()), limiteMensagens: 1, limiteDiario: 1 },
    1,
  );
  const { c, p } = await campanha(f, 2, {
    limiteDiario: 2,
    sequencia: [
      {
        aposHoras: 0,
        conteudos: [
          { texto: "A", intervaloSegundos: 30 },
          { texto: "B", intervaloSegundos: 30 },
        ],
      },
    ],
  });
  await drenar(f, 65);
  assert.equal(f.sent.length, 4);
  assert.equal(
    (await f.m.Message.findAll()).filter((x) => x.dados.campaignId === c.id)
      .length,
    4,
  );
  const outro = await f.campaign(p[0], {
    limiteDiario: 1,
    intervaloEnvioSegundos: 1,
    sequencia,
  });
  f.advance(3600000);
  await f.s.estadoCampanha(outro.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 5);
});
test("histórico e mensagens do celular não bloqueiam cota, e avulsos mantêm seu limite global", async (t) => {
  const f = await fixture(t);
  await f.s.configurar(
    { ...(await f.s.config()), limiteMensagens: 1, limiteDiario: 1 },
    1,
  );
  await f.m.Message.create({
    id: crypto.randomUUID(),
    chave: "hist",
    direcao: "saida",
    estado: "enviado",
    createdAt: f.now(),
    dados: { historico: true },
  });
  await f.m.Message.create({
    id: crypto.randomUUID(),
    chave: "cel",
    direcao: "saida",
    estado: "enviado",
    createdAt: f.now(),
    dados: {},
  });
  const l = await f.lead();
  await f.s.manual(l.id, [{ texto: "Manual teste" }], true);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  await f.s.manual(l.id, [{ texto: "Segundo manual" }], true);
  f.advance(60000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
});
test("submissão local não vira envio confirmado; ACK, entrega e leitura evoluem sem regressão", async (t) => {
  const f = await fixture(t);
  await campanha(f);
  await f.s.tick();
  let msg = await f.m.Message.findOne({ where: { direcao: "saida" } });
  assert.equal(msg.estado, "aguardando_confirmacao");
  let s = await f.s.resumo();
  assert.equal(s.followupsEnviados, 0);
  assert.equal(s.aguardandoConfirmacao, 1);
  await f.wa.callbacks.onStatus(chave(msg), { status: 2 });
  s = await f.s.resumo();
  assert.equal(s.followupsEnviados, 1);
  assert.equal(s.entregues, 0);
  assert.equal(s.aguardandoConfirmacao, 0);
  await f.wa.callbacks.onStatus(chave(msg), { status: 3 });
  await f.wa.callbacks.onStatus(chave(msg), { status: 4 });
  await f.wa.callbacks.onStatus(chave(msg), { status: 2 });
  await f.wa.callbacks.onStatus(chave(msg), { status: 0, codigo: "479" });
  await msg.reload();
  assert.equal(msg.estado, "lido");
  assert.equal((await f.s.resumo()).entregues, 1);
});
test("rejeição do WhatsApp remove sucesso, expõe código seguro e interrompe restante desta inscrição", async (t) => {
  const f = await fixture(t);
  await campanha(f, 1, {
    sequencia: [{ aposHoras: 0, conteudos: [{ texto: "A" }, { texto: "B" }] }],
  });
  await f.s.tick();
  const msg = await f.m.Message.findOne();
  await f.wa.callbacks.onStatus(chave(msg), { status: 0, codigo: "479" });
  await f.wa.callbacks.onStatus(chave(msg), { status: 2 });
  await drenar(f, 70);
  assert.equal(f.sent.length, 1);
  const s = await f.s.resumo();
  assert.equal(s.followupsEnviados, 0);
  assert.equal(s.falhasEnvio, 1);
  assert.deepEqual(s.campanhas[0].erros, ["479"]);
});
test("ACK de outro destinatário ou de entrada não confirma a tentativa", async (t) => {
  const f = await fixture(t);
  await campanha(f);
  await f.s.tick();
  const msg = await f.m.Message.findOne();
  await f.wa.callbacks.onStatus(
    { ...chave(msg), remoteJid: "5511999999999@s.whatsapp.net" },
    { status: 3 },
  );
  await f.wa.callbacks.onStatus(
    { ...chave(msg), fromMe: false },
    { status: 3 },
  );
  assert.equal((await f.s.resumo()).followupsEnviados, 0);
});
for (const [nome, retorno] of [
  ["vazio", undefined],
  [
    "chave divergente",
    {
      key: {
        id: "outro",
        remoteJid: "5531980000000@s.whatsapp.net",
        fromMe: true,
      },
      message: { conversation: "x" },
    },
  ],
])
  test(
    "retorno " +
      nome +
      " permanece incerto e não é repetido ao recuperar a fila",
    async (t) => {
      const f = await fixture(t, {
        waOptions: { enviar: async () => retorno },
      });
      await campanha(f);
      await f.s.tick();
      let msg = await f.m.Message.findOne();
      assert.equal(msg.estado, "incerto");
      assert.equal(msg.dados.erroEnvio, "RETORNO_ENVIO_INVALIDO");
      assert.equal((await f.s.resumo()).followupsEnviados, 0);
      await f.s.recuperar();
      await drenar(f, 3);
      assert.equal(await f.m.Message.count(), 1);
    },
  );
test("ACK que chega antes do retorno não é apagado nem perde raw ao salvar metadados", async (t) => {
  const f = await fixture(t);
  const enviar = f.wa.enviar;
  f.wa.enviar = async (jid, body, opt) => {
    await f.wa.callbacks.onStatus(
      { id: opt.messageId, remoteJid: jid, fromMe: true },
      { status: 3 },
    );
    await f.wa.callbacks.onOutbound(opt.messageId, {
      destino: jid,
      raw: "cifrado-teste",
    });
    return enviar(jid, body, opt);
  };
  await campanha(f);
  await f.s.tick();
  const msg = await f.m.Message.findOne();
  assert.equal(msg.estado, "entregue");
  assert.equal(msg.dados.raw, "cifrado-teste");
  assert.equal(msg.dados.whatsappStatus, 3);
});
test("sucessos antigos sem ACK ficam separados, não são apagados nem reenviados", async (t) => {
  const f = await fixture(t);
  const { c, p } = await campanha(f);
  await f.m.Message.create({
    id: crypto.randomUUID(),
    chave: "antiga",
    leadId: p[0].id,
    direcao: "saida",
    estado: "enviado",
    createdAt: f.now(),
    dados: { jobId: "anterior", campaignId: c.id, proativo: true },
  });
  const s = await f.s.resumo();
  assert.equal(s.followupsEnviados, 0);
  assert.equal(s.aguardandoConfirmacao, 1);
  assert.equal(
    (await f.m.Message.findOne({ where: { chave: "antiga" } })).estado,
    "enviado",
  );
});
async function adaptador(t) {
  const f = await fixture(t),
    sockets = [];
  const lib = {
    initAuthCreds: () => ({ registered: false }),
    BufferJSON: { replacer: (k, v) => v, reviver: (k, v) => v },
    proto: { Message: { AppStateSyncKeyData: { fromObject: (v) => v } } },
    Browsers: { macOS: () => ["Mac OS", "Chrome", "14.4"] },
    default(opts) {
      const sock = {
        ev: new EventEmitter(),
        ws: new EventEmitter(),
        opts,
        user: { id: "5527999998741@s.whatsapp.net" },
        onWhatsApp: async (jid) => [{ exists: true, jid }],
        end() {},
        sendMessage: async (jid, content, { messageId }) => ({
          key: { remoteJid: jid, id: messageId, fromMe: true },
          message: { conversation: content.text },
          status: 1,
        }),
      };
      sockets.push(sock);
      return sock;
    },
  };
  const s = criarServico({
    db: f.db,
    m: f.m,
    store: f.store,
    env: f.env,
    cofre: cofre(f.env),
    agora: f.now,
    waFactory: (o) =>
      criarWhatsapp({
        ...o,
        carregar: async () => lib,
        resolverVersao: async () => [2, 3000, 1],
        saida: { info() {}, warn() {} },
      }),
  });
  f.cleanup.push(() => s.parar());
  await s.preparar();
  await s.whatsapp.conectar();
  const sock = sockets[0];
  sock.ev.emit("connection.update", { connection: "open" });
  await wait(() => s.whatsapp.state().status === "conectado");
  return { ...f, s, sock };
}
test("adaptador real consulta destino canônico, preserva raw cifrado para getMessage e processa ACK nativo/entrega/LID", async (t) => {
  const f = await adaptador(t);
  f.sock.onWhatsApp = async () => [
    { exists: true, jid: "553180000000@s.whatsapp.net" },
  ];
  const base = f.sock.sendMessage,
    envios = [];
  f.sock.sendMessage = async (...args) => {
    envios.push(args);
    return base(...args);
  };
  await campanha(f);
  await f.s.tick();
  let msg = await f.m.Message.findOne();
  assert.equal(envios[0][0], "553180000000@s.whatsapp.net");
  assert.equal(msg.estado, "aguardando_confirmacao");
  assert.ok(msg.dados.raw.startsWith("v1."));
  assert.ok(!msg.dados.raw.includes("Mensagem fictícia"));
  const decoded = await f.sock.opts.getMessage({
    id: chave(msg).id,
    remoteJid: msg.dados.whatsappJid,
  });
  assert.equal(decoded.conversation, "Mensagem fictícia de teste");
  f.sock.ws.emit("CB:ack,class:message", {
    attrs: { id: chave(msg).id, from: "s.whatsapp.net" },
  });
  await wait(async () => {
    await msg.reload();
    return msg.estado === "enviado";
  });
  f.sock.signalRepository = {
    lidMapping: { getPNForLID: async () => msg.dados.whatsappJid },
  };
  f.sock.ev.emit("messages.update", [
    {
      key: { id: chave(msg).id, remoteJid: "123456789@lid", fromMe: true },
      update: { status: 3 },
    },
  ]);
  await wait(async () => {
    await msg.reload();
    return msg.estado === "entregue";
  });
  assert.equal((await f.s.resumo()).entregues, 1);
});
test("adaptador captura rejeição assíncrona do protocolo e não conta retorno sendMessage como sucesso", async (t) => {
  const f = await adaptador(t);
  await campanha(f);
  await f.s.tick();
  const msg = await f.m.Message.findOne();
  f.sock.ev.emit("messages.update", [
    {
      key: chave(msg),
      update: {
        status: 0,
        messageStubParameters: ["479", "credencial que não deve sair"],
      },
    },
  ]);
  await wait(async () => {
    await msg.reload();
    return msg.estado === "falhou";
  });
  assert.equal(msg.dados.erroEnvio, "479");
  assert.equal((await f.s.resumo()).followupsEnviados, 0);
});
test("número não registrado é falha antes da transmissão, sem tentativa de sendMessage", async (t) => {
  const f = await adaptador(t);
  let enviados = 0;
  f.sock.onWhatsApp = async () => [];
  f.sock.sendMessage = async () => {
    enviados++;
  };
  await campanha(f);
  await f.s.tick();
  const msg = await f.m.Message.findOne();
  assert.equal(enviados, 0);
  assert.equal(msg.estado, "falhou");
  assert.equal(msg.dados.erroEnvio, "DESTINO_SEM_WHATSAPP");
});

test("API oculta payload raw/metadata e identifica sucesso antigo sem confirmação", async (t) => {
  const { servidor } = require("./http.test.cjs"),
    f = await servidor(t),
    l = await f.lead();
  const conv = await f.s.conversa({
    jid: l.telefone + "@s.whatsapp.net",
    nome: l.nome,
  });
  await conv.update({ leadId: l.id });
  await f.m.Message.create({
    id: crypto.randomUUID(),
    chave: "legado",
    leadId: l.id,
    direcao: "saida",
    estado: "enviado",
    dados: { jobId: "legado", raw: "SEGREDO_INTERNO" },
  });
  await f.m.Message.create({
    id: crypto.randomUUID(),
    chave: "falha",
    leadId: l.id,
    direcao: "saida",
    estado: "falhou",
    dados: { jobId: "falha", raw: "SEGREDO_INTERNO", erroEnvio: "479" },
  });
  const res = await f.call("conversas/" + conv.id + "/mensagens");
  assert.equal(res.status, 200);
  assert.equal(
    res.body.find((x) => x.chave === "legado").estado,
    "sem_confirmacao_antigo",
  );
  assert.equal(res.body.find((x) => x.chave === "falha").erroEnvio, "479");
  assert.ok(!JSON.stringify(res.body).includes("SEGREDO_INTERNO"));
  assert.ok(res.body.every((x) => !x.dados));
});

test("pausa geral durante consulta externa impede a transmissão posterior", async (t) => {
  const f = await adaptador(t);
  let enviados = 0;
  f.sock.onWhatsApp = async (jid) => {
    await f.s.configurar({ ...(await f.s.config()), pausaGeral: true }, 1);
    return [{ exists: true, jid }];
  };
  f.sock.sendMessage = async () => {
    enviados++;
  };
  await campanha(f);
  await f.s.tick();
  assert.equal(enviados, 0);
  const msg = await f.m.Message.findOne();
  assert.equal(msg.estado, "falhou");
  assert.equal(msg.dados.erroEnvio, "PAUSA_GERAL");
});
test("rejeição recebida antes do retorno não é sobrescrita nem libera o próximo conteúdo", async (t) => {
  const f = await fixture(t);
  const original = f.wa.enviar;
  f.wa.enviar = async (jid, body, opt) => {
    await f.wa.callbacks.onStatus(
      { remoteJid: jid, id: opt.messageId, fromMe: true },
      { status: 0, codigo: "463" },
    );
    return original(jid, body, opt);
  };
  await campanha(f, 1, {
    sequencia: [{ aposHoras: 0, conteudos: [{ texto: "A" }, { texto: "B" }] }],
  });
  await f.s.tick();
  await drenar(f, 65);
  assert.equal(f.sent.length, 1);
  assert.equal((await f.m.Message.findOne()).estado, "falhou");
});
