const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs");
const wait = async (fn) => {
  const end = Date.now() + 6000;
  while (!fn()) {
    if (Date.now() > end) throw Error("UI não concluiu operação");
    await new Promise((r) => setTimeout(r, 20));
  }
};
async function ui(t, f) {
  const dom = new JSDOM(
      '<!doctype html><html><body><div id="pp-root" class="pp-root"></div></body></html>',
      {
        url: f.origin + "/atendimento/planos-pacotes.html",
        runScripts: "outside-only",
      },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.structuredClone = structuredClone;
  w.AbortSignal = AbortSignal;
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.fetch = (u, o = {}) =>
    fetch(new URL(u, f.origin), {
      ...o,
      headers: { ...o.headers, Authorization: "Bearer " + f.tokens[1] },
    });
  for (const n of ["recorrencia", "ui", "atendimento", "gestor"])
    await w.eval(
      fs.readFileSync(
        path.resolve(
          __dirname,
          "../../frontend/components/planos-pacotes/" + n + ".js",
        ),
        "utf8",
      ),
    );
  return w;
}
const button = (w, label, scope = w.document) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent === label);
const field = (w, label, scope = w.document) =>
  [...scope.querySelectorAll("label.pp-field")]
    .find((n) => n.querySelector("span")?.textContent === label)
    ?.querySelector("input,select,textarea");
function fill(w, el, value) {
  assert.ok(el);
  el.value = value;
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
  el.dispatchEvent(new w.Event("change", { bubbles: true }));
}
test("redesign: cria e edita plano, calcula resumo ao digitar e mantém alternância cards/tabela", async (t) => {
  const f = await preparar(t),
    w = await ui(t, f),
    root = w.document.getElementById("pp-root");
  assert.equal(root.querySelectorAll(".pp-main-stats .pp-stat").length, 4);
  assert.equal(root.querySelectorAll(".pp-secondary-stats .pp-stat").length, 6);
  assert.ok(root.querySelector(".pp-chart svg"));
  assert.equal(root.querySelectorAll(".pp-tabs .pp-icon").length, 6);
  button(w, "Novo plano").click();
  const d = w.document.querySelector("dialog");
  assert.ok(d.getAttribute("aria-labelledby"));
  fill(w, field(w, "Nome do plano", d), "Cuidado Premium");
  fill(w, field(w, "Valor final (R$)", d), "239,90");
  button(w, "Adicionar serviço", d).click();
  const search = d.querySelector("input[type=search]");
  search.value = "Banho";
  search.dispatchEvent(new w.Event("input"));
  await wait(() => d.querySelector(".pp-search-results button"));
  d.querySelector(".pp-search-results button").click();
  await wait(() =>
    d.querySelector("[data-unit]").textContent.includes("80,00"),
  );
  fill(w, field(w, "Quantidade", d), "4");
  const summary = () =>
    [...d.querySelectorAll("section")].find(
      (x) => x.querySelector("h2")?.textContent === "Resumo financeiro",
    ).textContent;
  assert.match(summary(), /320,00/);
  assert.match(summary(), /80,10/);
  assert.match(summary(), /25/);
  assert.equal(d.querySelectorAll("[role=switch]").length, 2);
  button(w, "Salvar plano", d).click();
  await wait(
    () => !w.document.querySelector("dialog") && button(w, "Meus planos"),
  );
  await wait(() => button(w, "Meus planos").disabled === false);
  button(w, "Meus planos").click();
  await wait(() => root.querySelector(".pp-plan-grid"));
  assert.match(root.textContent, /Cuidado Premium/);
  button(w, "Tabela").click();
  assert.ok(root.querySelector(".pp-table"));
  button(w, "Editar").click();
  const edit = w.document.querySelector("dialog");
  fill(w, field(w, "Nome do plano", edit), "Cuidado Atualizado");
  button(w, "Salvar plano", edit).click();
  await wait(
    () =>
      !w.document.querySelector("dialog") &&
      root.textContent.includes("Cuidado Atualizado"),
  );
  const rows = await f.call(1, "planos");
  assert.equal(rows.body[0].nome, "Cuidado Atualizado");
  assert.equal(Number(rows.body[0].valor), 239.9);
  assert.equal(rows.body[0].dados.itens[0].quantidade, 4);
});
test("redesign: seis abas, gráfico personalizado, oito seções e validação de contratação dentro do modal", async (t) => {
  const f = await preparar(t);
  await f.contratar();
  const w = await ui(t, f),
    root = w.document.getElementById("pp-root");
  button(w, "Últimos 12 meses").click();
  await wait(() => root.querySelectorAll(".pp-chart-point").length === 12);
  button(w, "Personalizado").click();
  fill(w, field(w, "Início do gráfico"), "2026-10-01");
  fill(w, field(w, "Fim do gráfico"), "2026-12-31");
  button(w, "Atualizar gráfico").click();
  await wait(() => root.querySelectorAll(".pp-chart-point").length === 3);
  const point = root.querySelector(".pp-chart-point");
  point.dispatchEvent(new w.Event("focus"));
  assert.equal(root.querySelector(".pp-tooltip").hidden, false);
  assert.match(root.querySelector(".pp-tooltip").textContent, /contratações/);
  button(w, "Renovações").click();
  await wait(() => root.textContent.includes("Acompanhamento das renovações"));
  assert.equal(root.querySelectorAll(".pp-main-stats .pp-stat").length, 4);
  button(w, "Planos contratados").click();
  await wait(() => button(w, "Nova contratação"));
  button(w, "Nova contratação").click();
  const d = w.document.querySelector("dialog");
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() => d.querySelector("#pp-feedback"));
  assert.match(
    d.querySelector("#pp-feedback").textContent,
    /Selecione o cliente e o pet/,
  );
  button(w, "Fechar", d).click();
  button(w, "Configurações").click();
  await wait(() => button(w, "Salvar configurações"));
  assert.equal(root.querySelectorAll(".pp-settings-grid>.pp-card").length, 8);
  fill(w, field(w, "Capacidade simultânea"), "3");
  button(w, "Salvar configurações").click();
  await wait(
    () =>
      button(w, "Salvar configurações") &&
      !button(w, "Salvar configurações").disabled,
  );
  assert.equal((await f.call(1, "config")).body.dados.capacidade, 3);
  button(w, "Histórico de consumo").click();
  await wait(() => root.textContent.includes("Envios e tentativas"));
  assert.match(root.textContent, /Pet \/ tutor/);
  assert.ok(button(w, "Próximos relatórios"));
  await new Promise((r) => setImmediate(r));
});
