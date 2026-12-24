const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { EventEmitter } = require("node:events"),
  { fixture } = require("./fixture.cjs"),
  { criarWhatsapp } = require("../../backend/salesAI/whatsapp"),
  { cofre } = require("../../backend/salesAI/segredos");
const wait = async (fn) => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw Error("Timed out");
};
function libFake(sockets) {
  return {
    initAuthCreds: () => ({
      registered: false,
      key: Buffer.from("credencial-teste"),
    }),
    BufferJSON: {
      replacer: (k, v) =>
        v?.type === "Buffer"
          ? { type: "Buffer", data: Buffer.from(v.data).toString("base64") }
          : v,
      reviver: (k, v) =>
        v?.type === "Buffer" ? Buffer.from(v.data, "base64") : v,
    },
    proto: { Message: { AppStateSyncKeyData: { fromObject: (v) => v } } },
    Browsers: { macOS: (nome) => ["Mac OS", nome, "14.4"] },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
    DisconnectReason: { loggedOut: 401 },
    default(opts) {
      const ev = new EventEmitter(),
        s = {
          ev,
          opts,
          user: { id: "5531999991111:1@s.whatsapp.net" },
          end() {
            this.ended = true;
          },
          logout: async () => {
            s.loggedOut = true;
          },
          sendMessage: async (jid, content) => ({ key: { jid }, content }),
        };
      sockets.push(s);
      return s;
    },
  };
}
test("socket e autenticação Sales são próprios; chaves persistem e desconexão não toca cliente", async (t) => {
  const f = await fixture(t),
    sockets = [],
    lib = libFake(sockets),
    cliente = { connected: true, creds: Buffer.from("cliente") },
    received = [];
  const options = {
    m: f.m,
    cofre: cofre(f.env),
    log: async () => {},
    onMessage: async (b) => received.push(b),
    onChat: async () => {},
    onReceipt: async () => {},
    carregar: async () => lib,
    resolverVersao: async (lib) =>
      (await lib.fetchLatestBaileysVersion()).version,
    saida: { info() {}, warn() {} },
  };
  const wa = criarWhatsapp(options);
  f.cleanup.push(() => wa.parar());
  await Promise.all([wa.conectar(), wa.conectar()]);
  assert.equal(sockets.length, 1);
  const auth = sockets[0].opts.auth;
  await auth.keys.set({ "pre-key": { 100: Buffer.from("sales-key") } });
  const r = await f.m.Auth.findOne({ where: { tipo: "pre-key" } });
  assert.ok(!r.valor.includes("sales-key"));
  assert.equal(
    (await auth.keys.get("pre-key", ["100"]))["100"].toString(),
    "sales-key",
  );
  sockets[0].ev.emit("connection.update", { connection: "open" });
  await wait(() => wa.state().status === "conectado");
  assert.equal(wa.state().numero, "5531999991111");
  sockets[0].ev.emit("messages.upsert", {
    type: "notify",
    messages: [
      {
        key: { id: "group", remoteJid: "123@g.us" },
        message: { conversation: "grupo" },
      },
      {
        key: { id: "personal", remoteJid: "5531999990000@s.whatsapp.net" },
        message: { conversation: "oi" },
      },
    ],
  });
  await wait(() => received.length === 1);
  assert.equal(received[0].id, "personal");
  await wa.desconectar();
  assert.equal(cliente.connected, true);
  assert.equal(cliente.creds.toString(), "cliente");
  assert.ok((await f.m.Auth.count()) > 0);
  await wa.conectar();
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].opts.auth.creds.key.toString(), "credencial-teste");
  await wa.desconectar({ apagar: true });
  assert.equal(await f.m.Auth.count(), 0);
});
test("segunda instância não inicia simultaneamente a mesma sessão comercial", async (t) => {
  const f = await fixture(t),
    sockets = [],
    opts = {
      m: f.m,
      cofre: cofre(f.env),
      log: async () => {},
      onMessage: async () => {},
      onChat: async () => {},
      onReceipt: async () => {},
      carregar: async () => libFake(sockets),
      resolverVersao: async (lib) =>
        (await lib.fetchLatestBaileysVersion()).version,
      saida: { info() {}, warn() {} },
    };
  const a = criarWhatsapp(opts),
    b = criarWhatsapp(opts);
  f.cleanup.push(
    () => a.parar(),
    () => b.parar(),
  );
  await a.conectar();
  await assert.rejects(() => b.conectar(), /Outra instância/);
  assert.equal(sockets.length, 1);
});
async function comercial(t, extra = {}) {
  const f = await fixture(t),
    sockets = [],
    events = [],
    lib = libFake(sockets);
  const options = {
    m: f.m,
    cofre: cofre(f.env),
    log: async (event, ref, data) => events.push({ event, data }),
    onMessage: async () => {},
    onChat: async () => {},
    onReceipt: async () => {},
    carregar: async () => lib,
    resolverVersao: async () => [2, 3000, 1234567890],
    saida: { info() {}, warn() {} },
    ...extra,
  };
  const wa = criarWhatsapp(options);
  f.cleanup.push(() => wa.parar());
  return { ...f, wa, sockets, events, lib };
}
test("QR chega mesmo com sincronização de histórico bloqueada em outra fila", async (t) => {
  let finish,
    started = false;
  const f = await comercial(t, {
    onChat: async () => {
      started = true;
      await new Promise((r) => (finish = r));
    },
  });
  await f.wa.conectar();
  f.sockets[0].ev.emit("messaging-history.set", {
    chats: [{ id: "5531999990000@s.whatsapp.net", name: "Histórico fictício" }],
    messages: [],
  });
  await wait(() => started);
  f.sockets[0].ev.emit("connection.update", { qr: "qr-ficticio-de-teste" });
  await wait(() => f.wa.state().status === "qr");
  assert.ok(f.wa.state().qr.startsWith("data:image/png"));
  assert.equal(f.wa.state().etapa, "qr_disponivel");
  finish();
});
test("falha de importação não volta silenciosamente para desconectado e preserva diagnóstico", async (t) => {
  const f = await comercial(t, {
    carregar: async () => {
      throw Object.assign(Error("segredo-que-nao-deve-vazar"), {
        code: "ERR_MODULE_NOT_FOUND",
      });
    },
  });
  await assert.rejects(() => f.wa.conectar());
  const state = f.wa.state();
  assert.equal(state.status, "erro");
  assert.equal(state.erro.codigo, "ERR_MODULE_NOT_FOUND");
  assert.ok(!JSON.stringify(state).includes("segredo-que"));
  assert.equal(state.etapa, "carregando_baileys");
});
test("carregamento sem resposta tem prazo e libera uma nova tentativa", async (t) => {
  const f = await comercial(t, {
    carregar: async () => new Promise(() => {}),
    prazoEtapaMs: 5,
  });
  await assert.rejects(() => f.wa.conectar(), /tempo limite/);
  assert.equal(f.wa.state().status, "erro");
  assert.match(f.wa.state().erro.codigo, /PRAZO/);
  assert.equal(f.sockets.length, 0);
});
test("socket sem QR ou conexão termina com erro visível em vez de esperar indefinidamente", async (t) => {
  const f = await comercial(t, { prazoConexaoMs: 5 });
  await f.wa.conectar();
  await wait(() => f.wa.state().status === "erro");
  assert.equal(f.wa.state().erro.codigo, "PRAZO_QR");
  assert.equal(f.sockets[0].ended, true);
});
test("desconectar durante importação não recria socket nem credenciais tardias", async (t) => {
  let finish;
  const f = await comercial(t, {
    carregar: () => new Promise((r) => (finish = r)),
  });
  const connecting = f.wa.conectar();
  await wait(() => !!finish);
  await f.wa.desconectar({ apagar: true });
  finish(f.lib);
  await connecting;
  assert.equal(f.sockets.length, 0);
  assert.equal(await f.m.Auth.count(), 0);
  assert.equal(f.wa.state().status, "desconectado");
});
test("credencial indecifrável mantém o registro e identifica erro comercial sem revelar conteúdo", async (t) => {
  const f = await comercial(t);
  await f.m.Auth.create({
    id: "bad-auth",
    tipo: "creds",
    chave: "principal",
    valor: "autenticacao-comercial-invalida",
  });
  await assert.rejects(() => f.wa.conectar(), /autenticação comercial/);
  assert.equal(f.wa.state().erro.codigo, "AUTH_DECRYPT");
  assert.equal(await f.m.Auth.count(), 1);
  assert.equal(f.sockets.length, 0);
});
test("restart 515 reconecta a sessão comercial sem apagar sua autenticação", async (t) => {
  const f = await comercial(t);
  await f.wa.conectar();
  const old = f.sockets[0];
  old.ev.emit("creds.update", { registered: true });
  await wait(() => f.events.length >= 0);
  old.ev.emit("connection.update", {
    connection: "close",
    lastDisconnect: { error: { output: { statusCode: 515 } } },
  });
  await wait(() => f.sockets.length === 2);
  assert.ok((await f.m.Auth.count()) > 0);
  old.ev.emit("connection.update", { qr: "qr-antigo" });
  f.sockets[1].ev.emit("connection.update", { connection: "open" });
  await wait(() => f.wa.state().status === "conectado");
  assert.equal(f.wa.state().qr, null);
});

test("perfil comercial usa Chrome com histórico habilitado e mantém autenticação própria", async (t) => {
  const f = await comercial(t);
  await f.wa.conectar();
  assert.deepEqual(f.sockets[0].opts.browser, ["Mac OS", "Chrome", "14.4"]);
  assert.equal(f.sockets[0].opts.syncFullHistory, true);
  assert.equal(await f.m.Auth.count(), 1);
});
test("regressão 428 antes do QR: configuração Web atravessa o ramo rejeitado para Desktop", async (t) => {
  const f = await comercial(t);
  const criar = f.lib.default;
  f.lib.default = (opts) => {
    const sock = criar(opts);
    setImmediate(() => {
      if (opts.browser[1] === "Desktop")
        sock.ev.emit("connection.update", {
          connection: "close",
          lastDisconnect: { error: { output: { statusCode: 428 } } },
        });
      else
        sock.ev.emit("connection.update", {
          qr: "pareamento-comercial-ficticio-v49",
        });
    });
    return sock;
  };
  await f.wa.conectar();
  await wait(() => f.wa.state().status === "qr");
  assert.equal(f.sockets.length, 1);
  assert.equal(f.wa.state().tentativa, 0);
  assert.equal(f.wa.state().erro, null);
  assert.ok(f.wa.state().qr.startsWith("data:image/png"));
  assert.equal(await f.m.Auth.count(), 1);
});
test("histórico com contatos LID/PN registra conversas e mensagens sem criar leads", async (t) => {
  let f;
  f = await comercial(t, {
    onChat: (b) => f.s.conversa(b),
    onMessage: (b) => f.s.receber(b),
    onSync: (b) => f.s.atualizarSincronizacao(b),
  });
  await f.wa.conectar();
  f.sockets[0].ev.emit("messaging-history.set", {
    contacts: [
      {
        id: "1234567890123@lid",
        phoneNumber: "5531999990000@s.whatsapp.net",
        name: "Pet Shop Histórico",
      },
    ],
    chats: [{ id: "1234567890123@lid" }],
    messages: [
      {
        key: { remoteJid: "1234567890123@lid", id: "old-lid" },
        message: { conversation: "Conversa anterior" },
        messageTimestamp: 1797944400,
      },
    ],
    progress: 100,
  });
  await wait(() => f.wa.state().sincronizacao.estado === "lote_recebido");
  const c = await f.m.Conversation.findOne();
  assert.equal(c.jid, "5531999990000@s.whatsapp.net");
  assert.equal(c.nome, "Pet Shop Histórico");
  assert.equal(await f.m.Message.count(), 1);
  assert.equal(await f.m.Lead.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("chats.upsert/update e mapeamento posterior preservam a conversa visível sem adivinhar telefone", async (t) => {
  let f;
  f = await comercial(t, { onChat: (b) => f.s.conversa(b) });
  await f.wa.conectar();
  f.sockets[0].ev.emit("chats.upsert", [
    { id: "123123123123@lid", name: "Aguardando telefone" },
  ]);
  await wait(() => f.wa.state().sincronizacao.conversasRecebidas === 1);
  assert.equal((await f.m.Conversation.findOne()).jid, "123123123123@lid");
  f.sockets[0].ev.emit("lid-mapping.update", {
    lid: "123123123123@lid",
    pn: "5531999990000@s.whatsapp.net",
  });
  await wait(
    () =>
      f.wa.normalizarJid("123123123123@lid") === "5531999990000@s.whatsapp.net",
  );
  f.sockets[0].ev.emit("contacts.update", [
    { id: "123123123123@lid", name: "Nome definitivo" },
  ]);
  f.sockets[0].ev.emit("chats.update", [
    { id: "123123123123@lid", conversationTimestamp: 1797944400 },
  ]);
  await wait(() => f.wa.state().sincronizacao.conversasRecebidas === 2);
  const c = await f.m.Conversation.findOne();
  assert.equal(await f.m.Conversation.count(), 1);
  assert.equal(c.jid, "5531999990000@s.whatsapp.net");
  assert.equal(c.nome, "Nome definitivo");
  assert.equal(await f.m.Lead.count(), 0);
});
