const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture, root } = require("./fixture.cjs");
const { JSDOM } = require("jsdom"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  path = require("node:path");
function statsDOM(data, erro) {
  const dom = new JSDOM(
    '<div id="statClientes">1911</div><div id="statAgendamentos"></div><div id="statVendas"></div><div id="statTicket"></div>',
  );
  const source = fs.readFileSync(
    path.join(root, "frontend/dashboard.js"),
    "utf8",
  );
  const start = source.indexOf("  async loadStats() {"),
    end = source.indexOf("  // === INDICADORES DO ATENDIMENTO", start);
  const app = vm.runInNewContext("({" + source.slice(start, end) + "})", {
    document: dom.window.document,
    console: { error() {} },
  });
  app.apiFetch = async () => {
    if (erro) throw Error("falha");
    return data;
  };
  app.formatCurrency = (x) => String(x);
  return { dom, app };
}
for (const [valor, esperado] of [
  [0, "0"],
  ["0", "0"],
  [3, "3"],
  [undefined, "—"],
  [null, "—"],
  ["", "—"],
  [-1, "—"],
])
  test("card usa somente clientesMes " + JSON.stringify(valor), async () => {
    const { app, dom } = statsDOM({ clientesMes: valor, clientes: 1911 });
    await app.loadStats();
    assert.equal(
      dom.window.document.getElementById("statClientes").textContent,
      esperado,
    );
    dom.window.close();
  });
test("falha da API não mantém o total antigo nem mostra zero inventado", async () => {
  const { app, dom } = statsDOM(null, true);
  await app.loadStats();
  assert.equal(
    dom.window.document.getElementById("statClientes").textContent,
    "—",
  );
  dom.window.close();
});
test("janeiro sem novos clientes retorna zero, preserva total e isola empresas", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-01T15:00:00Z"),
  });
  const f = await fixture(t);
  await f.m.Cliente.bulkCreate([
    {
      nome: "Novembro",
      empresa_id: 1,
      createdAt: new Date("2026-11-14T15:00Z"),
    },
    {
      nome: "Dezembro",
      empresa_id: 1,
      createdAt: new Date("2026-12-05T15:00Z"),
    },
    {
      nome: "Outro tenant",
      empresa_id: 2,
      createdAt: new Date("2027-01-01T15:00Z"),
    },
  ]);
  const r = await f.api("/api/dashboard/resumo");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.clientes, 2);
  assert.equal(r.body.clientesMes, 0);
  assert.equal(r.body.entradasPethubMes, 0);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(
    (await f.api("/api/dashboard/resumo", { empresa: 2 })).body.clientesMes,
    1,
  );
  assert.equal(
    (await f.api("/api/dashboard/resumo", { empresa: null })).status,
    403,
  );
});
test("data original prevalece sobre entrada/importação e updatedAt não muda o mês", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-01T15:00:00Z"),
  });
  const f = await fixture(t);
  const old = await f.m.Cliente.create({
    nome: "Importado agora",
    empresa_id: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await f.I.salvar(f.db, 1, old.id, { cadastro_original: "14/11/2026" });
  await f.m.Cliente.create({
    nome: "Novo real",
    empresa_id: 1,
    createdAt: new Date(),
  });
  await f.m.Cliente.create({
    nome: "Antigo editado hoje",
    empresa_id: 1,
    createdAt: new Date("2026-12-20T15:00Z"),
    updatedAt: new Date(),
  });
  const r = await f.api("/api/dashboard/resumo");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.clientes, 3);
  assert.equal(r.body.clientesMes, 1);
  assert.equal(r.body.entradasPethubMes, 2);
  assert.equal(
    (await old.reload()).createdAt.toISOString(),
    "2027-01-01T15:00:00.000Z",
  );
});
test("virada do ano usa Brasília e não reaproveita cache do mês anterior", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-01T02:59:59Z"),
  });
  const f = await fixture(t);
  await f.m.Cliente.create({
    nome: "Último minuto dezembro",
    empresa_id: 1,
    createdAt: new Date("2027-01-01T02:59:00Z"),
  });
  await f.m.Cliente.create({
    nome: "Janeiro",
    empresa_id: 1,
    createdAt: new Date("2027-01-01T03:00:00Z"),
  });
  let r = await f.api("/api/dashboard/resumo");
  assert.equal(r.body.clientesMes, 1);
  assert.equal(r.body.periodoClientes.inicio, "2026-12-01T03:00:00.000Z");
  t.mock.timers.tick(1000);
  r = await f.api("/api/dashboard/resumo");
  assert.equal(r.body.clientesMes, 1);
  assert.equal(r.body.periodoClientes.inicio, "2027-01-01T03:00:00.000Z");
  assert.equal(f.cacheStore.size, 2);
});
