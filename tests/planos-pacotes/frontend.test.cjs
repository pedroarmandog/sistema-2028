const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs");
const espera = async (fn) => {
  const ate = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > ate) throw Error("Tempo de espera da UI excedido.");
    await new Promise((r) => setTimeout(r, 20));
  }
};
test("interface real consulta APIs: visão geral, novo plano, contrato, configurações e navegação", async (t) => {
  const f = await preparar(t);
  await f.contratar();
  const dom = new JSDOM(
      '<!doctype html><html><body><div class="pp" id="pp-root"></div></body></html>',
      {
        url: f.origin + "/atendimento/planos-pacotes.html",
        runScripts: "outside-only",
      },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.__API_BASE__ = "/api";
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
  w.fetch = (url, o = {}) =>
    fetch(new URL(url, f.origin), {
      ...o,
      headers: { ...o.headers, Authorization: "Bearer " + f.tokens[1] },
    });
  for (const n of ["recorrencia", "ui", "atendimento", "gestor"])
    await w.eval(
      fs.readFileSync(
        path.join(
          __dirname,
          "../../frontend/components/planos-pacotes/" + n + ".js",
        ),
        "utf8",
      ),
    );
  const btn = (s, within = w.document) =>
    [...within.querySelectorAll("button")].find((b) => b.textContent === s);
  assert.match(
    w.document.querySelector("#pp-root").textContent,
    /Planos ativos/,
  );
  btn("Meus planos").click();
  await espera(() => btn("Novo plano"));
  btn("Novo plano").click();
  await espera(() => w.document.querySelector("dialog"));
  const d = w.document.querySelector("dialog");
  assert.match(d.textContent, /Serviços inclusos/);
  btn("Fechar", d).click();
  btn("Planos contratados").click();
  await espera(() => btn("Gerenciar"));
  btn("Gerenciar").click();
  await espera(() =>
    w.document
      .querySelector("dialog")
      ?.textContent.includes("Histórico de consumo"),
  );
  assert.match(w.document.querySelector("dialog").textContent, /260,00/);
  btn("Fechar", w.document.querySelector("dialog")).click();
  btn("Configurações").click();
  await espera(() => btn("Salvar configurações"));
  assert.match(
    w.document.querySelector("#pp-root").textContent,
    /Horário de envio/,
  );
  assert.match(
    w.document.querySelector("#pp-root").textContent,
    /Lembrete de renovação/,
  );
  btn("Histórico de consumo").click();
  await espera(() => btn("Próximos relatórios"));
  assert.ok(btn("Consumos anteriores"));
  await espera(() =>
    w.document
      .querySelector("#pp-root")
      .textContent.includes("Envios e tentativas"),
  );
  await new Promise((resolve) => setImmediate(resolve));
});
