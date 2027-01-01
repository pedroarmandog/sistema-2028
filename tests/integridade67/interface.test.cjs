"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { fixture } = require("./fixture.cjs");
const wait = async (fn) => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw Error("Interface não concluiu");
};
test("interface vincula pessoas com percentuais próprios, salva na API e reapresenta depois de reabrir", async (t) => {
  const f = await fixture(t);
  const perfil = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTOS",
    tipo: "produto",
  });
  await f.m.Profissional.bulkCreate([
    { id: 10, empresa_id: 1, nome: "Gustavo", codigo: "A" },
    { id: 20, empresa_id: 1, nome: "Mariana", codigo: "B" },
  ]);
  const dom = new JSDOM(
      '<button id="btnVincularProfissionais">Vincular</button>',
      { runScripts: "outside-only" },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  w.ApiClient = {
    getPerfisComissao: async () =>
      f.m.PerfilComissao.findAll().then((x) => x.map((r) => r.toJSON())),
    request: async (p, o = {}) => {
      if (p === "/profissionais")
        return f.m.Profissional.findAll().then((x) => x.map((r) => r.toJSON()));
      const r = await f.call(
        "/api" + p,
        o.method || "GET",
        o.body ? JSON.parse(o.body) : undefined,
      );
      if (r.status >= 400) throw Error(r.body.error);
      return r.body;
    },
  };
  w.eval(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/item/comissao-profissionais.js"),
      "utf8",
    ),
  );
  w.document.querySelector("button").click();
  await wait(
    () => w.document.querySelectorAll('input[type="checkbox"]').length === 2,
  );
  const boxes = [...w.document.querySelectorAll('input[type="checkbox"]')],
    perc = [...w.document.querySelectorAll('input[type="number"]')];
  boxes.forEach((x) => (x.checked = true));
  perc[0].value = "5";
  perc[1].value = "3";
  [...w.document.querySelectorAll("button")]
    .find((x) => x.textContent === "Salvar vínculos")
    .click();
  await wait(() => w.document.body.textContent.includes("Vínculos salvos"));
  const a = await f.c.listar(1, perfil.id);
  assert.deepEqual(
    a.regras.map((x) => x.percentual),
    [5, 3],
  );
  [...w.document.querySelectorAll("button")]
    .find((x) => x.textContent === "Fechar")
    .click();
  w.document.getElementById("btnVincularProfissionais").click();
  await wait(
    () => w.document.querySelectorAll('input[type="checkbox"]').length === 2,
  );
  assert.ok(
    [...w.document.querySelectorAll('input[type="checkbox"]')].every(
      (x) => x.checked,
    ),
  );
  assert.deepEqual(
    [...w.document.querySelectorAll('input[type="number"]')].map(
      (x) => x.value,
    ),
    ["5", "3"],
  );
  const api = await f.call("/api/comissoes");
  assert.equal(api.status, 200);
  assert.equal(api.body.length, 2);
  assert.ok(
    api.body.every(
      (x) => x.id.startsWith("vinculo-") && [10, 20].includes(x.profissionalId),
    ),
  );
});
