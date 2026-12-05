"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const source = fs.readFileSync("frontend/mobile/services/push.js", "utf8");
function lab({
  existente = true,
  trocar = false,
  abortar = false,
  falhaSalvar = false,
  keyInvalida = false,
} = {}) {
  const ec = crypto.createECDH("prime256v1");
  ec.generateKeys();
  const key = ec.getPublicKey();
  let get = 0,
    subscribe = 0,
    unsubscribe = 0,
    post = 0;
  const sub = {
    endpoint: "https://push.example/este-dispositivo",
    options: {
      applicationServerKey: trocar
        ? new Uint8Array(65).buffer
        : Uint8Array.from(key).buffer,
    },
    unsubscribe: async () => {
      unsubscribe++;
      return true;
    },
    toJSON: () => ({
      endpoint: sub.endpoint,
      keys: { auth: "test", p256dh: "test" },
    }),
  };
  const manager = {
    getSubscription: async () => {
      get++;
      return existente ? sub : null;
    },
    subscribe: async (o) => {
      subscribe++;
      assert.equal(o.applicationServerKey.length, 65);
      if (abortar)
        throw Object.assign(Error("Registration failed - push service error"), {
          name: "AbortError",
        });
      return sub;
    },
  };
  const win = {
    isSecureContext: true,
    PushManager: function () {},
    Notification: {
      permission: "granted",
      requestPermission: async () => {
        throw Error("Não pedir novamente.");
      },
    },
  };
  vm.runInNewContext(source, {
    window: win,
    navigator: { serviceWorker: {}, onLine: true, userAgent: "Android" },
    Notification: win.Notification,
    MobileApi: {
      get: async () => ({
        vapidPublicKey: keyInvalida ? "invalid" : key.toString("base64url"),
      }),
      post: async (path) => {
        post++;
        if (falhaSalvar) throw Error("API indisponível");
        return { ativo: true };
      },
    },
    ArrayBuffer,
    Uint8Array,
    atob,
    console: { warn() {}, log() {}, error() {} },
    setTimeout: (fn, ms) => setTimeout(fn, ms === 600 ? 0 : ms),
    clearTimeout,
  });
  win.MobilePush.setRegistration({
    active: { state: "activated" },
    pushManager: manager,
  });
  return {
    api: win.MobilePush,
    contagem: () => ({ get, subscribe, unsubscribe, post }),
  };
}
test("reutiliza inscrição válida sem exigir controller da página; dois cliques compartilham a ativação", async () => {
  const f = lab(),
    a = f.api.ativarNotificacoes(),
    b = f.api.ativarNotificacoes();
  assert.equal(a, b);
  assert.equal((await a).ok, true);
  assert.equal(f.contagem().subscribe, 0);
  assert.equal(f.contagem().unsubscribe, 0);
  assert.equal(f.contagem().post, 1);
  assert.equal(await f.api.isSubscribed(), true);
});
test("chave alterada renova somente este dispositivo; chave inválida não chama serviço push", async () => {
  const f = lab({ trocar: true });
  assert.equal((await f.api.ativarNotificacoes()).ok, true);
  assert.equal(f.contagem().unsubscribe, 1);
  assert.equal(f.contagem().subscribe, 1);
  const bad = lab({ keyInvalida: true });
  assert.equal((await bad.api.ativarNotificacoes()).ok, false);
  assert.equal(bad.contagem().subscribe, 0);
  assert.equal(bad.contagem().unsubscribe, 0);
});
test("falha externa tem tentativa limitada e diagnóstico sem falso sucesso nem apagamento das inscrições", async () => {
  const f = lab({ existente: false, abortar: true });
  const r = await f.api.ativarNotificacoes();
  assert.equal(r.ok, false);
  assert.equal(r.code, "PUSH_SERVICE_UNAVAILABLE");
  assert.equal(r.etapa, "inscricao");
  assert.equal(f.contagem().subscribe, 2);
  assert.equal(f.contagem().unsubscribe, 0);
  assert.equal(f.contagem().post, 0);
});
test("falha ao salvar não é apresentada como notificação ativada", async () => {
  const f = lab({ falhaSalvar: true });
  assert.equal((await f.api.ativarNotificacoes()).ok, false);
  assert.equal(await f.api.isSubscribed(), false);
  assert.equal(f.contagem().unsubscribe, 0);
});
