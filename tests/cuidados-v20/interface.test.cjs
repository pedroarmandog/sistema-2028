const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  path = require("path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("../planos-pacotes/fixture.cjs"),
  sharp = require("sharp");
async function wait(fn) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("A interface não concluiu a operação");
}
async function setup(t, f, id) {
  const dom = new JSDOM(
      '<!doctype html><html><body><main class="main-content"><div class="sidebar-right"><div class="total-section"></div><div class="professional-section"></div><div class="transport-section"></div></div></main></body></html>',
      {
        url: f.origin + "/agendamento-detalhes.html?id=" + id,
        runScripts: "outside-only",
      },
    ),
    w = dom.window;
  t.after(async () => {
    await new Promise((r) => setTimeout(r, 100));
    w.close();
  });
  w.structuredClone = structuredClone;
  w.AbortSignal = AbortSignal;
  w.confirm = () => true;
  w.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.fetch = async (u, o = {}) => {
    const r = await fetch(new URL(u, f.origin), {
      ...o,
      headers: { ...o.headers, Authorization: "Bearer " + f.tokens[1] },
    });
    return r;
  };
  for (const file of ["ui", "atendimento", "integracoes"])
    w.eval(
      fs.readFileSync(
        path.resolve(
          __dirname,
          "../../frontend/components/planos-pacotes/" + file + ".js",
        ),
        "utf8",
      ),
    );
  await wait(() => w.document.querySelector("#pp-care-sidebar"));
  return w;
}
function field(scope, label) {
  return [...scope.querySelectorAll("label.pp-field")]
    .find((n) => n.querySelector("span")?.textContent === label)
    ?.querySelector("input,textarea,select");
}
function fill(w, input, value) {
  assert.ok(input);
  input.value = value;
  input.dispatchEvent(new w.Event("input", { bubbles: true }));
}
function button(scope, label) {
  return [...scope.querySelectorAll("button")].find(
    (n) => n.textContent === label,
  );
}
test("interface mantém check-in/out, checklist e fotos; relatório HTML padrão e ações; lateral sem duplicar", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } }),
    w = await setup(t, f, link.agendamento_id),
    d = w.document;
  assert.deepEqual(
    [...d.querySelector(".sidebar-right").children].map(
      (x) => x.id || x.className,
    ),
    [
      "total-section",
      "pp-care-sidebar",
      "professional-section",
      "transport-section",
    ],
  );
  assert.equal(button(d, "Visualizar relatório"), undefined);
  await w.PacotesAtendimento.abrir(link.agendamento_id);
  let modal = d.querySelector("dialog"),
    section = modal.querySelector(".pp-care-checkin");
  fill(w, field(section, "Observações"), "Chegou tranquilo");
  const image = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "#efaa44" },
  })
    .webp()
    .toBuffer();
  const ref = "/uploads/foto-teste.webp";
  f.s.midias.salvar = async (emp, bytes) => {
    f.armazenamento.set(emp + ":" + ref, { bytes, tipo: "image/webp" });
    return { url: ref };
  };
  const inp = section.querySelector("[type=file]");
  Object.defineProperty(inp, "files", {
    value: [new w.File([image], "foto.webp", { type: "image/webp" })],
  });
  inp.dispatchEvent(new w.Event("change"));
  await wait(() => section.textContent.includes("1 fotos salvas."));
  const checkinBtn = button(section, "Confirmar chegada");
  checkinBtn.click();
  await wait(() => d.querySelector(".pp-care-arrival-details"));
  await wait(() => !checkinBtn.disabled);
  modal = d.querySelector("dialog");
  assert.equal(modal.querySelector(".pp-care-arrival-details").open, false);
  section = modal.querySelector(".pp-care-checkout");
  assert.equal(
    section.querySelectorAll(".pp-care-evaluation .pp-field").length,
    4,
  );
  assert.equal(section.querySelectorAll(".pp-care-notes textarea").length, 2);
  assert.ok(section.querySelector(".pp-care-upload-grid input[type=search]"));
  assert.ok(section.querySelector(".pp-care-upload-grid input[type=file]"));
  const care = field(section, "Escovação");
  care.checked = true;
  care.dispatchEvent(new w.Event("change"));
  fill(w, field(section, "Observações"), "Concluído com cuidado");
  const finish = button(modal, "Confirmar finalização");
  finish.click();
  await wait(() => button(d, "Visualizar / baixar relatório"));
  await wait(() => !finish.disabled);
  await wait(() =>
    button(d.querySelector("#pp-care-sidebar"), "Visualizar relatório"),
  );
  const a = await f.s.m.Atendimento.findOne({
    where: { agendamento_id: link.agendamento_id },
  });
  assert.equal(a.estado, "concluido");
  assert.equal(a.relatorio.checkout.observacoes, "Concluído com cuidado");
  assert.deepEqual(a.relatorio.checkout.checklist, ["Escovação"]);
  assert.equal(a.relatorio.checkin.fotos.length, 1);
  assert.equal(await f.s.m.Consumo.count(), 1);
  await w.PacotesAtendimento.pdf(a.id);
  const report = d.querySelector(".pp-report-modal");
  assert.ok(report.querySelector("iframe").hasAttribute("srcdoc"));
  assert.equal(report.querySelector("iframe").getAttribute("sandbox"), "");
  assert.match(report.querySelector("iframe").srcdoc, /Escovação/);
  assert.ok(button(report, "Baixar HTML"));
  assert.ok(button(report, "Exportar PDF"));
  assert.ok(button(report, "Enviar pelo WhatsApp"));
  assert.equal(await f.s.m.Consumo.count(), 1);
  w.dispatchEvent(new w.Event("pethub:atendimento-atualizado"));
  await wait(() => d.querySelectorAll("#pp-care-sidebar").length === 1);
});
