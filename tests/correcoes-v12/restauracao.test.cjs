"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { Sequelize } = require("sequelize"),
  { EventEmitter } = require("node:events"),
  crypto = require("node:crypto"),
  vm = require("node:vm"),
  fs = require("node:fs");
const tick = () => new Promise((r) => setImmediate(r));
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await tick();
  }
  throw Error("Estado não alcançado.");
}
function factory() {
  let src = fs.readFileSync("backend/services/whatsappService.js", "utf8");
  src =
    src.slice(0, src.indexOf("const diagnostico=require(")) +
    "\nmodule.exports={criarServico};";
  const m = { exports: {} };
  vm.runInNewContext(src, {
    module: m,
    exports: m.exports,
    require: (id) =>
      id === "qrcode" ? {} : id === "pino" ? () => ({}) : require(id),
    Buffer,
    Date,
    Promise,
    process: { env: {} },
    console: { info() {}, warn() {} },
    setTimeout,
    clearTimeout,
    AbortController,
  });
  return m.exports.criarServico;
}
async function lab(t) {
  let clock = Date.now();
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    dialectModule: require("../helpers/whatsappSqlite"),
  });
  t.after(() => db.close());
  const original = crypto.randomBytes(32),
    chave = Buffer.from(
      crypto.hkdfSync(
        "sha256",
        original,
        Buffer.from("PetHub"),
        Buffer.from("WhatsApp/auth/v1"),
        32,
      ),
    ),
    store = () =>
      require("../../backend/services/whatsappAuthStore").criarRepositorio(
        db,
        chave,
        { agora: () => clock },
      );
  let totalQr = 0;
  function processo() {
    const sockets = [],
      timers = [],
      repo = store(),
      lib = {
        BufferJSON: {},
        initAuthCreds: () => ({
          registered: true,
          me: { id: "5531999990000@s.whatsapp.net" },
          segredo: "credencial-simulada",
        }),
        Browsers: { macOS: () => ["Web"] },
        DisconnectReason: {
          loggedOut: 401,
          restartRequired: 515,
          badSession: 500,
          forbidden: 403,
          connectionReplaced: 440,
        },
        default(conf) {
          const socket = {
            conf,
            ev: new EventEmitter(),
            end() {},
            logout: async () => {},
            user: { id: "5531999990000@s.whatsapp.net" },
          };
          sockets.push(socket);
          return socket;
        },
      };
    const s = factory()({
      repositorio: () => repo,
      carregar: async () => lib,
      resolverEmpresa: async (id) => Number(id),
      gerarQR: async () => {
        totalQr++;
        return "data:fake";
      },
      atualizarResumo: async () => {},
      agora: () => clock,
      agendar: (fn, ms) => {
        const timer = { fn, ms, unref() {} };
        timers.push(timer);
        return timer;
      },
      cancelar: (x) => {
        if (x) x.cancelado = true;
      },
    });
    return { s, sockets, timers, repo };
  }
  return {
    db,
    processo,
    chaveServidor: original.toString("hex"),
    avancar: (ms) => {
      clock += ms;
    },
    qr: () => totalQr,
  };
}
test("reinício normal restaura as credenciais cifradas sem novo QR; desconexão manual impede retorno", async (t) => {
  const f = await lab(t),
    a = f.processo();
  await a.s.inicializarCliente(1);
  a.sockets[0].ev.emit("connection.update", { connection: "open" });
  await until(() => a.s.isConectado(1));
  await a.s.suspender();
  const b = f.processo();
  await b.s.restaurar();
  assert.equal(b.sockets.length, 1);
  assert.equal(b.sockets[0].conf.auth.creds.segredo, "credencial-simulada");
  b.sockets[0].ev.emit("connection.update", { connection: "open" });
  await until(() => b.s.isConectado(1));
  assert.equal(f.qr(), 0);
  await b.s.desconectar(1);
  await b.s.suspender();
  const c = f.processo();
  await c.s.restaurar();
  assert.equal(c.sockets.length, 0);
  await c.s.suspender();
});
test("reinício abrupto espera posse expirar e monitor retoma sem duplicar sockets", async (t) => {
  const f = await lab(t),
    a = f.processo();
  await a.s.inicializarCliente(1);
  a.sockets[0].ev.emit("connection.update", { connection: "open" });
  await until(() => a.s.isConectado(1));
  await until(
    async () => !!(await f.db.models.PetHubWaAuth.findByPk("1")).restaurar,
  );
  const b = f.processo();
  b.s.iniciarMonitor();
  assert.equal(b.timers[0].ms, 1000);
  await b.timers[0].fn();
  await tick();
  assert.equal(b.sockets.length, 0);
  f.avancar(91000);
  await b.s.restaurar();
  await b.s.restaurar();
  assert.equal(b.sockets.length, 1);
  assert.equal(f.qr(), 0);
  await b.s.suspender();
  await a.s.suspender();
});
test("chave diferente falha de forma explícita e não apaga o vínculo salvo", async (t) => {
  const f = await lab(t),
    a = f.processo();
  await a.s.inicializarCliente(1);
  a.sockets[0].ev.emit("connection.update", { connection: "open" });
  await until(() => a.s.isConectado(1));
  await a.s.suspender();
  const repo =
    require("../../backend/services/whatsappAuthStore").criarRepositorio(
      f.db,
      crypto.randomBytes(32),
    );
  await assert.rejects(
    () => repo.adquirir("1", { BufferJSON: {} }, false),
    (e) => e.code === "WA_AUTH_UNREADABLE",
  );
  assert.equal(await f.db.models.PetHubWaAuth.count(), 1);
});
test("diagnóstico lê credenciais cifradas e não revela segredo nem modifica os registros", async (t) => {
  const f = await lab(t),
    a = f.processo();
  await a.s.inicializarCliente(1);
  a.sockets[0].ev.emit("connection.update", { connection: "open" });
  await until(() => a.s.isConectado(1));
  await a.s.suspender();
  const d = require("../../backend/scripts/diagnosticar-whatsapp-restauracao");
  const sem = await d.diagnosticar(f.db, {});
  assert.equal(sem.codigo, "WA_AUTH_CONFIG");
  const antes = await f.db.models.PetHubWaAuth.findByPk("1");
  const certo = await d.diagnosticar(f.db, {
    WHATSAPP_AUTH_KEY: f.chaveServidor,
  });
  assert.equal(certo.ok, true);
  assert.equal(certo.sessoes[0].credenciais_legiveis, true);
  assert.equal(JSON.stringify(certo).includes("credencial-simulada"), false);
  const errado = await d.diagnosticar(f.db, {
    WHATSAPP_AUTH_KEY: "a".repeat(64),
  });
  assert.equal(errado.ok, false);
  assert.equal(errado.sessoes[0].credenciais_legiveis, false);
  assert.equal(JSON.stringify(errado).includes("credencial-simulada"), false);
  assert.equal(
    (await f.db.models.PetHubWaAuth.findByPk("1")).restaurar,
    antes.restaurar,
  );
  assert.equal(await f.db.models.PetHubWaAuth.count(), 1);
});
