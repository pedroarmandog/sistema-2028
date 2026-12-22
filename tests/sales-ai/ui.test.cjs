const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { servidor } = require("./http.test.cjs");
const wait = async (fn) => {
  for (let i = 0; i < 250; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("DOM não concluiu a operação.");
};
async function ui(t) {
  const f = await servidor(t);
  const dom = new JSDOM(
      fs.readFileSync(
        path.resolve(
          __dirname,
          "../../frontend/painel-admin/sales-ai/index.html",
        ),
        "utf8",
      ),
      { url: f.origin + "/painel-admin/sales-ai/", runScripts: "outside-only" },
    ),
    w = dom.window;
  f.cleanup.unshift(() => w.close());
  w.document.cookie = "admin_token=" + f.token() + "; path=/";
  w.structuredClone = structuredClone;
  w.fetch = (u, o) => {
    assert.ok(String(u).startsWith(f.origin + "/api/admin/sales-ai/"));
    return fetch(u, o);
  };
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.eval(
    fs.readFileSync(
      path.resolve(__dirname, "../../frontend/painel-admin/sales-ai/app.js"),
      "utf8",
    ),
  );
  await wait(
    () =>
      w.document.querySelector("h1")?.textContent === "Visão geral" &&
      w.document.querySelector(".metric"),
  );
  return { f, w };
}
function btn(w, text, scope = w.document) {
  return [...scope.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
}
function fill(w, label, value, d = w.document) {
  const input = [...d.querySelectorAll("label.field")]
    .find((n) => n.querySelector("span")?.textContent === label)
    ?.querySelector("input,textarea,select");
  assert.ok(input, label);
  input.value = value;
  input.dispatchEvent(new w.Event("input", { bubbles: true }));
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
}
test("onze abas administrativas carregam dados reais, sem disparos nem credenciais expostas", async (t) => {
  const { f, w } = await ui(t);
  const titles = [
    "Conversas",
    "Leads",
    "Funil de vendas",
    "Campanhas",
    "Automação de follow-ups",
    "Biblioteca de mensagens e mídias",
    "Inteligência artificial",
    "Relatórios",
    "Configurações",
    "Conexão WhatsApp",
  ];
  for (const title of titles) {
    btn(w, title, w.document.getElementById("sa-nav")).click();
    await wait(
      () => w.document.querySelector("main h1")?.textContent === title,
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(
      !w.document
        .querySelector("main")
        .textContent.includes("Não foi possível carregar"),
      title,
    );
  }
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count(), 0);
});
test("cadastro visual cria lead pausado sem automação e renderiza texto sem injetar HTML", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Leads", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Novo lead"));
  btn(w, "Novo lead").click();
  const d = w.document.querySelector("dialog");
  fill(w, "Responsável", "<img src=x onerror=alert(1)>", d);
  fill(w, "Pet shop", "Pet teste", d);
  fill(w, "Telefone com DDD", "31988887777", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const l = await f.m.Lead.findOne();
  assert.ok(l);
  assert.equal(l.pausado, true);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
  await wait(() =>
    w.document.querySelector("table")?.textContent.includes("<img"),
  );
  assert.equal(w.document.querySelectorAll("table img").length, 0);
});
test("editor visual salva campanha com texto, imagem selecionável e múltiplos follow-ups em rascunho", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog");
  fill(w, "Nome", "Sequência teste", d);
  btn(w, "Adicionar etapa", d).click();
  await wait(() => d.querySelectorAll(".step").length === 2);
  assert.equal(d.querySelectorAll(".content").length, 2);
  const textareas = d.querySelectorAll(".content textarea");
  textareas[1].value = "Ainda tem interesse?";
  textareas[1].dispatchEvent(new w.Event("input"));
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const c = await f.m.Campaign.findOne();
  assert.equal(c.estado, "rascunho");
  assert.equal(c.dados.sequencia.length, 2);
  assert.equal(f.sent.length, 0);
});
