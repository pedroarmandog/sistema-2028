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
async function contratarModal(t) {
  const f = await preparar(t);
  await f.call(1, "planos", "POST", f.body(1));
  await f.ERP.Cliente.update({ nome: "JOÃO Gonçalves" }, { where: { id: 1 } });
  await f.ERP.Pet.update({ nome: "Mel - Açúcar" }, { where: { id: 1 } });
  const w = await ui(t, f);
  button(w, "Planos contratados").click();
  await wait(() => button(w, "Nova contratação"));
  button(w, "Nova contratação").click();
  const d = w.document.querySelector("dialog");
  const cliente = d.querySelector('[aria-label="Pesquisar cliente"]');
  fill(w, cliente, "joao");
  await wait(() => d.querySelector(".pp-search-results button"));
  d.querySelector(".pp-search-results button").click();
  const pet = d.querySelector('[aria-label="Pesquisar pet deste cliente"]');
  fill(w, pet, "mel acucar");
  await wait(() => d.querySelector(".pp-search-results button"));
  d.querySelector(".pp-search-results button").click();
  fill(w, field(w, "Início", d), f.hoje);
  fill(w, field(w, "Forma de pagamento", d), "Pix");
  return { f, w, d };
}
test("calendário da contratação: semanal explícito, alterar regra invalida prévia e mensal oferece semana/dia", async (t) => {
  const { f, w, d } = await contratarModal(t);
  fill(w, field(w, "Frequência de agendamento", d), "semanal");
  fill(w, field(w, "Dia da semana", d), "5");
  assert.equal(field(w, "Primeira data possível", d).value, "2026-12-04");
  assert.equal(
    d.querySelector('[data-date="2026-12-04"]').getAttribute("aria-pressed"),
    "true",
  );
  // Voltar para segunda usa a data de referência original, sem avançar outra semana inadvertidamente.
  fill(w, field(w, "Dia da semana", d), "1");
  assert.equal(field(w, "Primeira data possível", d).value, "2026-12-07");
  fill(w, field(w, "Dia da semana", d), "5");
  assert.equal(field(w, "Primeira data possível", d).value, "2026-12-04");
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() =>
    d.querySelector(".pp-schedule").textContent.includes("04/12/2026"),
  );
  fill(w, field(w, "Horário", d), "11:00");
  assert.equal(d.querySelector(".pp-schedule").textContent, "");
  button(w, "Confirmar contratação", d).click();
  await wait(() => d.querySelector("#pp-feedback"));
  assert.match(d.querySelector("#pp-feedback").textContent, /Confira a prévia/);
  fill(w, field(w, "Frequência de agendamento", d), "mensal");
  fill(w, field(w, "Repetir mensalmente por", d), "semana");
  assert.ok(field(w, "Semana do mês", d));
  assert.ok(field(w, "Dia da semana no mês", d));
  fill(w, field(w, "Semana do mês", d), "1");
  fill(w, field(w, "Dia da semana no mês", d), "5");
  fill(w, field(w, "Ocorrências", d), "2");
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() =>
    d.querySelector(".pp-schedule").textContent.includes("01/01/2027"),
  );
  assert.match(d.querySelector(".pp-schedule").textContent, /11:00/);
  fill(w, field(w, "Vencimento", d), "2026-12-31");
  assert.equal(
    d.querySelector(".pp-calendar-head button:last-child").disabled,
    true,
  );
  fill(w, field(w, "Vencimento", d), "2027-02-01");
  assert.equal(
    d.querySelector(".pp-calendar-head button:last-child").disabled,
    false,
  );
  button(w, "Fechar", d).click();
});
test("calendário personalizado permite clicar, remover, navegar meses e concluir com datas/horário persistidos", async (t) => {
  const { f, w, d } = await contratarModal(t);
  fill(w, field(w, "Frequência de agendamento", d), "personalizada");
  assert.equal(field(w, "Ocorrências", d).readOnly, true);
  d.querySelector('[data-date="2026-12-02"]').click();
  d.querySelector('[data-date="2026-12-09"]').click();
  assert.equal(field(w, "Ocorrências", d).value, "2");
  d.querySelector('[data-date="2026-12-02"]').click();
  assert.equal(field(w, "Ocorrências", d).value, "1");
  const jump = d.querySelector('[aria-label="Mês do calendário"]');
  fill(w, jump, "2027-01");
  assert.ok(d.querySelector('[data-date="2027-01-06"]'));
  d.querySelector('[data-date="2027-01-06"]').click();
  assert.equal(field(w, "Ocorrências", d).value, "2");
  assert.match(
    d.querySelector(".pp-calendar-summary").textContent,
    /09\/12\/2026/,
  );
  assert.match(
    d.querySelector(".pp-calendar-summary").textContent,
    /06\/01\/2027/,
  );
  fill(w, field(w, "Horário", d), "15:20");
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() =>
    d.querySelector(".pp-schedule").textContent.includes("06/01/2027"),
  );
  button(w, "Confirmar contratação", d).click();
  await wait(() => !w.document.querySelector("dialog"));
  await wait(() => button(w, "Gerenciar"));
  const ags = await f.ERP.Agendamento.findAll({
    where: { empresa_id: 1 },
    order: [["dataAgendamento", "ASC"]],
  });
  assert.equal(ags.length, 2);
  assert.ok(ags.every((a) => a.horario === "15:20"));
  assert.deepEqual(
    ags.map((a) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
      }).format(new Date(a.dataAgendamento)),
    ),
    ["2026-12-09", "2027-01-06"],
  );
});

test("resposta atrasada de prévia não autoriza contratação após alterar o horário", async (t) => {
  const { f, w, d } = await contratarModal(t);
  fill(w, field(w, "Frequência de agendamento", d), "semanal");
  const original = w.fetch;
  let soltar;
  w.fetch = async (u, o) => {
    const response = await original(u, o);
    if (String(u).endsWith("/previa")) await new Promise((r) => (soltar = r));
    return response;
  };
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() => typeof soltar === "function");
  fill(w, field(w, "Horário", d), "16:45");
  soltar();
  await wait(() => !button(w, "Conferir datas e disponibilidade", d).disabled);
  assert.equal(d.querySelector(".pp-schedule").textContent, "");
  button(w, "Confirmar contratação", d).click();
  await wait(() => d.querySelector("#pp-feedback"));
  assert.match(d.querySelector("#pp-feedback").textContent, /Confira a prévia/);
  assert.equal(await f.s.m.Contrato.count(), 0);
  button(w, "Fechar", d).click();
});
