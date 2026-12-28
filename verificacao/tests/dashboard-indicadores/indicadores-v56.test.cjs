const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module"),
  { Sequelize, DataTypes: D } = require("sequelize"),
  { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "../.."),
  frontend = fs.readFileSync(path.join(root, "frontend/dashboard.js"), "utf8"),
  html = fs.readFileSync(path.join(root, "frontend/dashboard.html"), "utf8");

async function fixture(t) {
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    dialectModule: require("./sqlite.cjs"),
    logging: false,
  });
  t.after(() => db.close());
  const Cliente = db.define(
    "Cliente",
    { nome: D.STRING, empresa_id: D.INTEGER },
    { timestamps: false },
  );
  const Pet = db.define(
    "Pet",
    {
      nome: D.STRING,
      empresa_id: D.INTEGER,
      raca: D.STRING,
      foto_url: D.STRING,
      cliente_id: D.INTEGER,
    },
    { timestamps: false },
  );
  const Agendamento = db.define(
    "Agendamento",
    {
      empresa_id: D.INTEGER,
      dataAgendamento: D.DATE,
      status: D.STRING,
      petId: D.INTEGER,
      horario: D.STRING,
      servico: D.STRING,
    },
    { tableName: "agendamentos", timestamps: false },
  );
  Pet.belongsTo(Cliente, { as: "cliente", foreignKey: "cliente_id" });
  Agendamento.belongsTo(Pet, { as: "pet", foreignKey: "petId" });
  await db.sync();
  let now = Date.parse("2026-12-28T13:00:00Z");
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }
  const cache = new Map(),
    file = path.join(root, "backend/controllers/dashboardController.js"),
    mod = { exports: {} };
  const models = { sequelize: db, Cliente, Pet, Agendamento };
  vm.runInNewContext(
    fs.readFileSync(file, "utf8"),
    {
      module: mod,
      exports: mod.exports,
      Date: Clock,
      console: { error() {}, log() {}, warn() {} },
      require: (name) =>
        name === "../models"
          ? models
          : name === "../utils/simpleCache"
            ? {
                get: (key) => cache.get(key),
                set: (key, value) => cache.set(key, value),
              }
            : createRequire(file)(name),
    },
    { filename: file },
  );
  const request = async (
    name = "petsNoEstabelecimento",
    empresaId = 1,
    query = { indicadores: "1" },
  ) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = JSON.parse(JSON.stringify(body));
        return this;
      },
    };
    await mod.exports[name](
      { user: empresaId == null ? {} : { empresaId }, query },
      res,
    );
    return res;
  };
  const agenda = (status, extras = {}) =>
    Agendamento.create({
      empresa_id: 1,
      status,
      horario: "10:00",
      servico: "Banho",
      dataAgendamento: new Date("2026-12-28T13:00:00Z"),
      ...extras,
    });
  return {
    db,
    Agendamento,
    Cliente,
    Pet,
    agenda,
    request,
    cache,
    setNow: (date) => {
      now = Date.parse(date);
    },
  };
}

test("cinco contagens refletem as situações da agenda, com isolamento, cancelados e limites do dia brasileiro", async (t) => {
  const f = await fixture(t);
  for (const status of [
    "agendado",
    "checkin",
    "em_andamento",
    "pronto",
    "concluido",
    "cancelado",
  ])
    await f.agenda(status);
  await f.agenda("em_andamento", { empresa_id: 2 });
  await f.agenda("concluido", {
    dataAgendamento: new Date("2026-12-28T02:59:59Z"),
  });
  await f.agenda("concluido", {
    dataAgendamento: new Date("2026-12-29T03:00:00Z"),
  });
  await f.agenda("agendado", {
    dataAgendamento: new Date("2026-12-28T03:00:00Z"),
  });
  await f.agenda("pronto", {
    dataAgendamento: new Date("2026-12-29T02:59:59Z"),
  });
  for (const name of ["petsNoEstabelecimento", "indicadoresAtendimento"]) {
    const r = await f.request(name, 1, { indicadores: "1", empresaId: "2" });
    assert.equal(r.statusCode, 200, JSON.stringify(r.body));
    assert.equal(r.body.agendados, 2);
    assert.equal(r.body.checkinSomente, 1);
    assert.equal(r.body.emAtendimento, 1);
    assert.equal(r.body.pronto ?? r.body.prontos, 2);
    assert.equal(r.body.finalizados, 1);
    assert.equal(r.body.checkin, 2); // compatibilidade com o agregado legado
    const b = await f.request(name, 2);
    assert.equal(b.body.emAtendimento, 1);
    assert.equal(b.body.agendados, 0);
    assert.equal(b.body.finalizados, 0);
    assert.equal((await f.request(name, null)).statusCode, 403);
  }
});

test("trocar situação desloca apenas um indicador e a consulta de contagens não devolve cache antigo", async (t) => {
  const f = await fixture(t),
    ag = await f.agenda("agendado");
  const legacy = await f.request("petsNoEstabelecimento", 1, {});
  assert.equal(legacy.body.agendados, 1);
  const fields = [
    "agendados",
    "checkinSomente",
    "emAtendimento",
    "pronto",
    "finalizados",
  ];
  for (const [index, status] of [
    "agendado",
    "checkin",
    "em_andamento",
    "pronto",
    "concluido",
  ].entries()) {
    await ag.update({ status });
    const r = await f.request();
    assert.equal(r.statusCode, 200);
    assert.equal(
      fields.reduce((total, field) => total + r.body[field], 0),
      1,
    );
    assert.equal(r.body[fields[index]], 1);
    assert.equal("lista" in r.body, false);
  }
  await ag.update({ status: "cancelado" });
  const r = await f.request();
  assert.equal(
    fields.reduce((total, field) => total + r.body[field], 0),
    0,
  );
});

test("lista e agregado do aplicativo gestor permanecem compatíveis, sem reutilizar o dia anterior", async (t) => {
  const f = await fixture(t);
  const cliente = await f.Cliente.create({ nome: "Tutor", empresa_id: 1 });
  const pet = await f.Pet.create({
    nome: "Pet",
    empresa_id: 1,
    cliente_id: cliente.id,
  });
  for (const status of ["checkin", "em_andamento", "pronto"])
    await f.agenda(status, { petId: pet.id });
  const r = await f.request("petsNoEstabelecimento", 1, {});
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.checkin, 2);
  assert.equal(r.body.lista.length, 3);
  assert.equal(r.body.lista[0].pet.nome, "Pet");
  f.setNow("2026-12-29T03:00:00Z");
  const next = await f.request("petsNoEstabelecimento", 1, {});
  assert.equal(next.body.checkin, 0);
  assert.equal(next.body.lista.length, 0);
});

function ui(t) {
  const dom = new JSDOM(html, { url: "https://pethub.test/dashboard.html" });
  t.after(() => dom.window.close());
  const methods = frontend.slice(
    frontend.indexOf("  renderIndicadores(data) {"),
    frontend.indexOf("  // === PERIÓDICOS ==="),
  );
  const app = vm.runInNewContext("({" + methods + "})", {
    document: dom.window.document,
    console,
  });
  return { app, w: dom.window };
}

test("interface atualiza os cinco cartões com as respostas principal e alternativa, preservando zero", async (t) => {
  const { app, w } = ui(t),
    d = w.document;
  assert.equal(
    d.querySelectorAll("#indicadoresContent .indicador-card").length,
    5,
  );
  assert.match(
    d.getElementById("indEmAtendimento").parentNode.textContent,
    /Em atendimento/,
  );
  assert.match(
    d.getElementById("indFinalizados").parentNode.textContent,
    /Checkout \/ Finalizados/,
  );
  app.apiFetch = async (endpoint, options) => {
    assert.match(endpoint, /indicadores=1/);
    assert.equal(options.cache, "no-store");
    return {
      agendados: 3,
      checkin: 8,
      checkinSomente: 0,
      emAtendimento: 8,
      pronto: 1,
      finalizados: 2,
    };
  };
  await app.loadIndicadores();
  assert.deepEqual(
    [
      "indAgendados",
      "indCheckin",
      "indEmAtendimento",
      "indProntos",
      "indFinalizados",
    ].map((id) => d.getElementById(id).textContent),
    ["3", "0", "8", "1", "2"],
  );
  app.apiFetch = async (endpoint) => {
    if (endpoint.includes("pets-no")) throw Error("Falha simulada");
    return {
      agendados: 0,
      checkin: 3,
      checkinSomente: 2,
      emAtendimento: 1,
      prontos: 0,
      finalizados: 4,
    };
  };
  await app.loadIndicadores();
  assert.deepEqual(
    [
      "indAgendados",
      "indCheckin",
      "indEmAtendimento",
      "indProntos",
      "indFinalizados",
    ].map((id) => d.getElementById(id).textContent),
    ["0", "2", "1", "0", "4"],
  );
});

test("atualização recebida durante uma consulta é aplicada em seguida sem consultas concorrentes", async (t) => {
  const { app, w } = ui(t);
  let release,
    calls = 0;
  app.apiFetch = async () => {
    if (++calls === 1)
      await new Promise((resolve) => {
        release = resolve;
      });
    return { emAtendimento: calls };
  };
  const loading = app.loadIndicadores();
  await app.loadIndicadores();
  assert.equal(calls, 1);
  release();
  await loading;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 2);
  assert.equal(w.document.getElementById("indEmAtendimento").textContent, "2");
});

test("eventos da agenda e retorno ao foco atualizam o Dashboard; mensagens de outra origem não acionam consulta", async (t) => {
  const { w } = ui(t);
  Object.defineProperty(w.document, "hidden", {
    value: false,
    configurable: true,
  });
  let channel,
    calls = 0,
    pending;
  const marker =
    "// Atualiza as contagens após mudanças da agenda em outra aba ou ao voltar ao Dashboard.";
  const src = frontend.slice(
    frontend.indexOf(marker),
    frontend.indexOf(
      "// ==========================================\n// USER PROFILE DROPDOWN",
      frontend.indexOf(marker),
    ),
  );
  vm.runInNewContext(src, {
    document: w.document,
    window: w,
    location: w.location,
    console,
    DashboardApp: {
      loadIndicadores: () => {
        calls++;
      },
    },
    BroadcastChannel: class {
      constructor(name) {
        assert.equal(name, "agendamentos_channel");
        channel = this;
      }
    },
    setTimeout: (fn) => {
      pending = fn;
      return 1;
    },
    clearTimeout: () => {
      pending = null;
    },
  });
  channel.onmessage({
    data: { type: "status-updated", status: "em_andamento" },
  });
  assert.ok(pending);
  pending();
  pending = null;
  assert.equal(calls, 1);
  w.dispatchEvent(
    new w.MessageEvent("message", {
      origin: "https://outro.test",
      data: { type: "status-updated" },
    }),
  );
  assert.equal(pending, null);
  w.dispatchEvent(new w.Event("focus"));
  assert.ok(pending);
  pending();
  assert.equal(calls, 2);
});

test("caso real de datas diferentes: dia 21 acompanha todas as transições e dia 28 permanece independente", async (t) => {
  const f = await fixture(t);
  const antigo = await f.agenda("agendado", {
    dataAgendamento: new Date("2026-12-21T13:00:00Z"),
  });
  await f.agenda("agendado");
  const hoje = await f.request();
  assert.equal(hoje.body.data, "2026-12-28");
  assert.equal(hoje.body.agendados, 1);
  assert.equal(hoje.body.emAtendimento, 0);
  for (const [status, field] of [
    ["agendado", "agendados"],
    ["checkin", "checkinSomente"],
    ["em_andamento", "emAtendimento"],
    ["pronto", "pronto"],
    ["concluido", "finalizados"],
  ]) {
    await antigo.update({ status });
    for (const endpoint of [
      "petsNoEstabelecimento",
      "indicadoresAtendimento",
    ]) {
      const result = await f.request(endpoint, 1, {
        indicadores: "1",
        data: "2026-12-21",
      });
      assert.equal(result.statusCode, 200);
      assert.equal(result.body.data, "2026-12-21");
      assert.equal(
        result.body[
          field === "pronto" && endpoint === "indicadoresAtendimento"
            ? "prontos"
            : field
        ],
        1,
      );
      const atual = await f.request(endpoint);
      assert.equal(atual.body.agendados, 1);
      assert.equal(atual.body.emAtendimento, 0);
      assert.equal(atual.body.finalizados, 0);
    }
  }
});

test("datas inválidas são rejeitadas nos dois endpoints em vez de consultar um dia diferente", async (t) => {
  const f = await fixture(t);
  for (const endpoint of ["petsNoEstabelecimento", "indicadoresAtendimento"]) {
    for (const data of [
      "21/12/2026",
      "2026-02-31",
      "2026-13-01",
      ["2026-12-21"],
      "",
    ]) {
      const r = await f.request(endpoint, 1, { indicadores: "1", data });
      assert.equal(r.statusCode, 400);
      assert.match(r.body.erro, /Data inválida/);
    }
  }
});

test("data escolhida aparece no quadro e Hoje volta à data informada pelo servidor", async (t) => {
  const { app, w } = ui(t);
  const marker =
    "// Atualiza as contagens após mudanças da agenda em outra aba ou ao voltar ao Dashboard.";
  const src = frontend.slice(
    frontend.indexOf(marker),
    frontend.indexOf(
      "// ==========================================\n// USER PROFILE DROPDOWN",
      frontend.indexOf(marker),
    ),
  );
  vm.runInNewContext(src, {
    document: w.document,
    window: w,
    location: w.location,
    console,
    DashboardApp: app,
    setTimeout,
    clearTimeout,
  });
  app.apiFetch = async (endpoint) =>
    endpoint.includes("data=2026-12-21")
      ? { data: "2026-12-21", emAtendimento: 1 }
      : { data: "2026-12-28", agendados: 1 };
  await app.loadIndicadores();
  const input = w.document.getElementById("indicadoresData"),
    periodo = w.document.getElementById("indicadoresPeriodo");
  assert.equal(input.value, "2026-12-28");
  assert.match(periodo.textContent, /hoje.*28\/12\/2026/);
  input.value = "2026-12-21";
  input.dispatchEvent(new w.Event("change"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(w.document.getElementById("indEmAtendimento").textContent, "1");
  assert.match(periodo.textContent, /21\/12\/2026/);
  w.document.getElementById("indicadoresHoje").click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(input.value, "2026-12-28");
  assert.equal(w.document.getElementById("indEmAtendimento").textContent, "0");
  assert.equal(w.document.getElementById("indAgendados").textContent, "1");
});

test("resposta atrasada de outra data não sobrescreve o dia que acabou de ser escolhido", async (t) => {
  const { app, w } = ui(t);
  let release,
    calls = 0;
  app.indicadoresDataFixa = "2026-12-21";
  app.apiFetch = async () => {
    if (++calls === 1) {
      await new Promise((resolve) => {
        release = resolve;
      });
      return { data: "2026-12-21", emAtendimento: 1 };
    }
    return { data: "2026-12-28", agendados: 1 };
  };
  const request = app.loadIndicadores();
  app.indicadoresDataFixa = "2026-12-28";
  await app.loadIndicadores();
  release();
  await request;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 2);
  assert.equal(
    w.document.getElementById("indicadoresData").value,
    "2026-12-28",
  );
  assert.equal(w.document.getElementById("indEmAtendimento").textContent, "0");
});
