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

test("prévia local destaca quatro sábados, recalcula validade/serviço, mantém marcas entre meses e remove título redundante", async (t) => {
  const { f, w, d } = await contratarModal(t);
  assert.equal(w.document.querySelector("#pp-root .pp-breadcrumb"), null);
  assert.equal(w.document.querySelector("#pp-root h1"), null);
  fill(w, field(w, "Início", d), "2026-12-05");
  fill(w, field(w, "Vencimento", d), "2027-01-03");
  fill(w, field(w, "Frequência de agendamento", d), "semanal");
  fill(w, field(w, "Dia da semana", d), "6");
  assert.equal(field(w, "Ocorrências", d).value, "4");
  assert.equal(field(w, "Ocorrências", d).readOnly, true);
  assert.equal(d.querySelectorAll(".pp-calendar-day.selected").length, 4);
  assert.equal(d.querySelectorAll(".pp-first-date").length, 1);
  assert.equal(d.querySelectorAll(".pp-recurring-date").length, 3);
  assert.equal(d.querySelectorAll(".pp-occurrence").length, 4);
  const next = d.querySelector(".pp-calendar-head button:last-child");
  next.click();
  assert.ok(d.querySelector('[data-date="2027-01-02"]'));
  d.querySelector(".pp-calendar-head button:first-child").click();
  assert.equal(d.querySelectorAll(".pp-calendar-day.selected").length, 4);
  const row = d.querySelectorAll(".pp-occurrence")[1];
  fill(w, row.querySelector('input[type="date"]'), "2026-12-13");
  assert.ok(d.querySelector('[data-date="2026-12-13"].selected'));
  assert.equal(
    d.querySelector('[data-date="2026-12-12"]').classList.contains("selected"),
    false,
  );
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() =>
    d.querySelector(".pp-schedule").textContent.includes("Disponível"),
  );
  fill(w, field(w, "Forma de pagamento", d), "Cartão");
  assert.equal(d.querySelector(".pp-schedule").textContent, "");
  fill(w, field(w, "Vencimento", d), "2026-12-12");
  assert.equal(field(w, "Ocorrências", d).value, "2");
  assert.equal(d.querySelectorAll(".pp-calendar-day.selected").length, 2);
  fill(w, field(w, "Serviço recorrente", d), "hidratacao-1");
  assert.equal(field(w, "Ocorrências", d).value, "1");
  assert.match(
    d.querySelector(".pp-contract-summary").textContent,
    /apenas 1 unidade/,
  );
  fill(w, field(w, "Serviço recorrente", d), "banho-1");
  fill(w, field(w, "Vencimento", d), "2027-01-03");
  assert.equal(field(w, "Ocorrências", d).value, "4");
  if (process.env.PETHUB_VISUAL_DIR) {
    const dir = process.env.PETHUB_VISUAL_DIR;
    fs.mkdirSync(dir, { recursive: true });
    for (const el of d.querySelectorAll("input")) {
      el.setAttribute("value", el.value);
      if (el.checked) el.setAttribute("checked", "");
    }
    for (const el of d.querySelectorAll("select"))
      for (const o of el.options) {
        if (o.value === el.value) o.setAttribute("selected", "");
        else o.removeAttribute("selected");
      }
    const css = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../frontend/components/planos-pacotes/estilos.css",
      ),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, "contratacao.html"),
      '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#eef3f8;font-family:Arial,sans-serif}' +
        css +
        "</style>" +
        w.document.body.innerHTML +
        '<script>const d=document.querySelector("dialog");d.removeAttribute("open");d.showModal();document.body.insertAdjacentHTML("beforeend", `<output id="layout-check" style="display:none">${JSON.stringify({viewport:innerWidth,bodyOverflow:document.documentElement.scrollWidth>innerWidth,dialogOverflow:d.scrollWidth>d.clientWidth})}</output>`);</script>',
    );
  }
});

test("consumo real em quatro etapas persiste na lista: 0, 25, 50, 75 e 100%, sem duplicar baixas", async (t) => {
  const f = await preparar(t);
  const p = await f.call(1, "planos", "POST", {
    ...f.body(),
    itens: [{ servicoId: "banho-1", quantidade: 4 }],
  });
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  const c = await f.call(1, "contratos", "POST", {
    chave: crypto.randomUUID(),
    planoId: p.body.id,
    clienteId: pet.cliente_id,
    petId: pet.id,
    inicio: f.hoje,
    pago: false,
    formaPagamento: "Pix",
    recorrencia: {
      tipo: "semanal",
      quantidade: 4,
      hora: "10:00",
      servicoId: "banho-1",
    },
  });
  assert.equal(c.status, 201);
  const links = await f.s.m.Vinculo.findAll({
    where: { contrato_id: c.body.id },
    order: [["agendamento_id", "ASC"]],
  });
  const w = await ui(t, f);
  for (let i = 0; i <= 4; i++) {
    button(w, "Planos contratados").click();
    await wait(
      () => w.document.querySelector(".pp-usage progress")?.value === i,
    );
    const barra = w.document.querySelector(".pp-usage");
    assert.match(
      barra.textContent,
      new RegExp(i + " utilizados.*" + (4 - i) + " restantes.*" + i * 25 + "%"),
    );
    assert.equal(barra.querySelector("progress").max, 4);
    if (i === 4) break;
    const rota = "agendamentos/" + links[i].agendamento_id + "/checkout";
    const agendamento = await f.ERP.Agendamento.findByPk(
      links[i].agendamento_id,
    );
    f.definirAgora(
      new Date(
        new Date(agendamento.dataAgendamento).toISOString().slice(0, 10) +
          "T15:00:00Z",
      ),
    );
    const body = { executados: [{ servicoId: "banho-1", quantidade: 1 }] };
    const resposta = await f.call(1, rota, "POST", body);
    assert.equal(resposta.status, 200, JSON.stringify(resposta.body));
    assert.equal((await f.call(1, rota, "POST", body)).status, 200);
    assert.equal(await f.s.m.Consumo.count(), i + 1);
  }
});


test("nova contratação exibe aviso de horários coincidentes e confirma sem exigir ajuste", async (t) => {
  const { f, w, d } = await contratarModal(t);
  await f.contratar();
  fill(w, field(w, "Frequência de agendamento", d), "semanal");
  fill(w, field(w, "Horário", d), "10:00");
  button(w, "Conferir datas e disponibilidade", d).click();
  await wait(() => d.querySelector(".pp-schedule").textContent.includes("Você pode confirmar"));
  assert.match(d.querySelector(".pp-schedule").textContent, /Já existem agendamentos/);
  button(w, "Confirmar contratação", d).click();
  await wait(() => !d.open && !button(w, "Confirmar contratação", d).disabled);
  assert.equal(await f.s.m.Contrato.count({ where: { empresa_id: 1 } }), 2);
  assert.equal(await f.s.m.Vinculo.count({ where: { empresa_id: 1 } }), 8);
  assert.equal(await f.s.m.Consumo.count(), 0);
});
