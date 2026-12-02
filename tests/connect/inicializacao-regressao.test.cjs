"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module"),
  express = require("express");
const file = path.resolve(__dirname, "../../backend/connect/index.js");
function carregar({
  env = {},
  semSDK = false,
  naoCarregarMiddleware = false,
} = {}) {
  const real = createRequire(file),
    logs = [],
    m = { exports: {} };
  const requireTest = (id) => {
    if (semSDK && id.startsWith("@modelcontextprotocol/sdk/"))
      throw Object.assign(Error("Cannot find module SDK"), {
        code: "MODULE_NOT_FOUND",
      });
    if (naoCarregarMiddleware && id === "../middleware/authUser")
      return { isEmpresaBloqueada: async () => false };
    return real(id);
  };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require: requireTest,
    module: m,
    exports: m.exports,
    process: { env },
    console: { warn: (...x) => logs.push(x) },
    setTimeout: () => ({ unref() {} }),
    setInterval: () => ({ unref() {} }),
  });
  return { ...m.exports, logs };
}
async function http(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  return "http://127.0.0.1:" + server.address().port;
}
test("SDK ausente é reproduzido e devolve instrução precisa, mantendo o ERP disponível", async (t) => {
  const m = carregar({
      env: { CONNECT_ORIGIN: "https://pethub-api-wdna.onrender.com" },
      semSDK: true,
    }),
    app = express();
  m.instalar(app, { ERP: {}, authUser() {}, authAdmin() {} });
  app.get("/erp", (_, res) => res.json({ ok: true }));
  const base = await http(t, app),
    r = await fetch(base + "/api/connect/status");
  assert.equal(r.status, 503);
  const b = await r.json();
  assert.equal(b.code, "CONNECT_SDK_PENDING");
  assert.match(b.erro, /npm ci --prefix backend\/connect --omit=dev/);
  assert.equal((await fetch(base + "/erp")).status, 200);
  assert(m.logs.some((x) => x.includes("etapa=sdk")));
});
test("origem inválida é diferenciada da falta do SDK sem revelar o valor configurado", async (t) => {
  const valor = "https://usuario:segredo-nao-publico@example.com/mcp",
    m = carregar({ env: { CONNECT_ORIGIN: valor }, semSDK: true }),
    app = express();
  m.instalar(app, { ERP: {}, authUser() {}, authAdmin() {} });
  const base = await http(t, app),
    r = await fetch(base + "/api/connect/status"),
    b = await r.json();
  assert.equal(b.code, "CONNECT_ORIGIN_INVALID");
  assert(!JSON.stringify(b).includes("segredo-nao-publico"));
  assert(!JSON.stringify(m.logs).includes("segredo-nao-publico"));
});
test("bootstrap completo configurado responde status com ERP e autenticação reais de teste", async (t) => {
  const f = await require("./fixture.cjs").preparar(t),
    m = carregar({
      env: { CONNECT_ORIGIN: "https://pethub-api-wdna.onrender.com" },
      naoCarregarMiddleware: true,
    }),
    app = express();
  m.instalar(app, {
    ERP: f.ERP,
    authUser: f.load("backend/middleware/authUser.js").authUser,
    authAdmin: f.load("backend/middleware/authAdmin.js").authAdmin,
  });
  const base = await http(t, app),
    r = await fetch(base + "/api/connect/status", {
      headers: { Authorization: "Bearer " + f.tokens[1] },
    });
  assert.equal(r.status, 200, await r.clone().text());
  const b = await r.json();
  assert.equal(b.empresa, 1);
  assert.equal(b.ativo, true);
  assert.equal(m.logs.length, 0);
});
test("HTML servido contém menus do Dashboard e script compartilhado com MIME JavaScript e caminho absoluto", async (t) => {
  const app = express(),
    root = path.resolve(__dirname, "../../frontend");
  app.use(express.static(root));
  app.use((req, res) =>
    res.status(404).type("html").send("Página não encontrada"),
  );
  const base = await http(t, app),
    page = await fetch(base + "/integracoes/index.html"),
    html = await page.text();
  assert(!html.includes("/frontend/inject-sidebar.js"));
  assert(!html.includes('/sidebar-component/sidebar-navigation.js'));
  assert(html.includes('/dashboard.js?v=20261202-connect-menus6'));
  assert(html.includes('class="sidebar"'));
  assert(html.includes('class="header"'));
  const old = await fetch(base + "/frontend/inject-sidebar.js");
  assert.equal(old.status, 404);
  assert.match(old.headers.get("content-type"), /text\/html/);
  const script = await fetch(base + "/dashboard.js?v=20261202-connect-menus6");
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type"), /(javascript|ecmascript)/);
  const js = await script.text();
  assert(js.includes('document.body.dataset.dashboardWidgets !== "off"'));
  assert(js.includes('function configurarDropdownInicioRapido'));
});
test("diagnóstico verifica arquivos/SDK sem iniciar consultas nem divulgar valores de ambiente", () => {
  const {
    diagnosticar,
  } = require("../../backend/scripts/diagnosticar-connect");
  const ok = diagnosticar({
    env: { CONNECT_ORIGIN: "https://pethub-api-wdna.onrender.com" },
  });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.match(ok.banco, /Não consultado/);
  const bad = diagnosticar({
    env: { CONNECT_ORIGIN: "https://user:secret-value@example.test/mcp" },
  });
  assert.equal(bad.ok, false);
  assert(!JSON.stringify(bad).includes("secret-value"));
});
