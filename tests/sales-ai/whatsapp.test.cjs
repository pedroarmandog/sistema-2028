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
    Browsers: { macOS: () => ["Sales Test", "Desktop", "1"] },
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
