"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs");
const tick = () => new Promise((r) => setTimeout(r, 10));
async function until(fn) {
  for (let n = 0; n < 200; n++) {
    if (fn()) return;
    await tick();
  }
  throw Error("Interface não chegou ao estado esperado");
}
async function ui(t, f, file, emp = 1, query = "") {
  const html = fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes", file),
      "utf8",
    ),
    dom = new JSDOM(html, {
      url: f.origin + "/integracoes/" + file + query,
      runScripts: "outside-only",
    }),
    w = dom.window;
  t.after(() => w.close());
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.fetch = (url, opts = {}) =>
    fetch(f.origin + url, {
      ...opts,
      headers: { ...opts.headers, Authorization: "Bearer " + f.tokens[emp] },
    });
  w.eval(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes/ui.js"),
      "utf8",
    ),
  );
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  return w;
}
test("Central real: cards, instruções sem conexão fictícia, teste e revogação por API", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1, "clientes offline_access"),
    w = await ui(t, f, "index.html");
  await until(
    () => w.document.querySelectorAll("#platforms article").length === 3,
  );
  assert.match(
    w.document.querySelector("#connections").textContent,
    /aguardando primeira consulta/,
  );
  const buttons = [...w.document.querySelectorAll("button")];
  buttons.find((b) => b.textContent === "Conectar / instruções").click();
  await until(() => w.document.querySelector("dialog"));
  assert.match(w.document.querySelector("dialog").textContent, /Plugins/);
  assert.match(
    w.document.querySelector("dialog").textContent,
    /https:\/\/pethub-api-wdna.onrender.com\/mcp/,
  );
  w.document.querySelector("dialog button").click();
  buttons.find((b) => b.textContent === "Testar integração").click();
  await until(() =>
    w.document
      .querySelector("dialog")
      ?.textContent.includes("Autorização validada"),
  );
  w.document.querySelector("dialog button").click();
  buttons.find((b) => b.textContent === "Revogar acesso").click();
  await until(() => w.document.querySelector("dialog"));
  [...w.document.querySelectorAll("dialog button")]
    .find((b) => b.textContent === "Confirmar revogação")
    .click();
  await until(() =>
    w.document.querySelector("#connections").textContent.includes("Revogada"),
  );
  await assert.rejects(f.s.bearer(g.access_token), /revogada/);
});
test("menu global é idempotente e fica depois de Configuração", async () => {
  const dom = new JSDOM(
    '<body><nav class="sidebar-nav"><div class="nav-item-with-submenu"><a id="configuracaoMenuItem">Configuração</a></div></nav></body>',
    { runScripts: "outside-only" },
  );
  await new Promise((r) =>
    dom.window.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  const source = fs.readFileSync(
    path.join(__dirname, "../../frontend/integracoes/menu.js"),
    "utf8",
  );
  dom.window.eval(source);
  dom.window.eval(source);
  assert.equal(
    dom.window.document.querySelectorAll("#integracoesMenuItem").length,
    1,
  );
  assert.equal(
    dom.window.document.querySelector(".nav-item-with-submenu")
      .nextElementSibling.id,
    "integracoesMenuItem",
  );
  dom.window.close();
});

test("erro 503 continua visível e encerra a indicação de verificação sem simular conexão", async (t) => {
  const dom = new JSDOM(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes/index.html"),
      "utf8",
    ),
    {
      url: "https://pethub-api-wdna.onrender.com/integracoes/index.html",
      runScripts: "outside-only",
    },
  );
  t.after(() => dom.window.close());
  await new Promise((r) =>
    dom.window.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  dom.window.fetch = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ erro: "SDK MCP ausente." }),
  });
  dom.window.eval(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes/ui.js"),
      "utf8",
    ),
  );
  dom.window.document.dispatchEvent(new dom.window.Event("DOMContentLoaded"));
  await until(() =>
    dom.window.document
      .querySelector("#feedback")
      .textContent.includes("SDK MCP ausente"),
  );
  assert.match(
    dom.window.document.querySelector("#module-status").textContent,
    /Indisponível/,
  );
  assert.equal(
    dom.window.document.querySelectorAll("#platforms article").length,
    0,
  );
});
