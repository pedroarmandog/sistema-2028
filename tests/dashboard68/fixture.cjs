const { Sequelize, DataTypes: D } = require("sequelize");
const express = require("express"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module");
const root = path.resolve(__dirname, "../..");
function load(file, stubs = {}) {
  const p = path.join(root, file),
    module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(p, "utf8"), {
    module,
    exports: module.exports,
    require: (n) => (Object.hasOwn(stubs, n) ? stubs[n] : createRequire(p)(n)),
    console,
    Buffer,
    process,
    __dirname: path.dirname(p),
    Date,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    TextDecoder,
  });
  return module.exports;
}
async function fixture(t) {
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    dialectModule: require("./sqlite-teste.cjs"),
  });
  const fonte = fs.readFileSync(
    path.join(root, "backend/models/Cliente.js"),
    "utf8",
  );
  const Cliente = vm.runInNewContext(
    fonte.slice(
      fonte.indexOf("const Cliente = sequelize.define("),
      fonte.indexOf("module.exports = { Cliente"),
    ) + "\nCliente;",
    { sequelize: db, DataTypes: D, require, Date },
  );
  const Empresa = db.define("Empresa", { nome: D.STRING });
  const Pet = db.define("Pet", {
    nome: D.STRING,
    especie: D.STRING,
    cliente_id: D.INTEGER,
    empresa_id: D.INTEGER,
    importacao_ref: D.STRING,
    foto_url: D.STRING,
  });
  const Agendamento = db.define("Agendamento", {
    empresa_id: D.INTEGER,
    dataAgendamento: D.DATE,
  });
  const Venda = db.define("Venda", {
    empresa_id: D.INTEGER,
    data: D.DATE,
    status: D.STRING,
    totais: D.JSON,
  });
  const Produto = db.define("Produto", {
    id: { type: D.STRING, primaryKey: true },
    empresa_id: D.INTEGER,
  });
  const m = {
    Cliente,
    Empresa,
    Pet,
    Agendamento,
    Venda,
    Produto,
    sequelize: db,
  };
  await db.sync();
  await Empresa.bulkCreate([
    { id: 1, nome: "Teste A" },
    { id: 2, nome: "Teste B" },
  ]);
  const I = require("../../backend/services/clienteInteligencia");
  await I.preparar(db);
  const B = load("backend/services/importacao/modelos.js", {
    "../../models/Cliente": { sequelize: db },
  });
  await B.preparar();
  let S;
  const P = load("backend/services/importacao/pets.js", { "./modelos": B });
  const CP = load("backend/services/importacao/clientesPets.js", {
    "./modelos": B,
    "./pets": P,
    "./servico": new Proxy({}, { get: (_, key) => S[key] }),
  });
  S = load("backend/services/importacao/servico.js", {
    "../../models/Cliente": { Cliente },
    "../../models/Produto": Produto,
    "../../models": m,
    "./modelos": B,
    "./clientesPets": CP,
  });
  const O = load("backend/services/importacao/operacoes.js", {
    "./servico": S,
    "./modelos": B,
    "./clientesPets": CP,
  });
  const processor = O.criarProcessador({
    db,
    Cliente,
    Empresa,
    Lote: B.Lote,
    Linha: B.Linha,
    log: { warn() {}, info() {}, error() {} },
  });
  const auth = (req, res, next) => {
    const empresa = Number(req.get("x-empresa"));
    if (empresa) req.user = { empresaId: empresa, id: 1 };
    next();
  };
  const cacheStore = new Map(),
    cache = {
      get: (k) => cacheStore.get(k),
      set: (k, v) => cacheStore.set(k, v),
    };
  const C = load("backend/controllers/dashboardController.js", {
    "../models": m,
    "../utils/simpleCache": cache,
  });
  const R = load("backend/routes/importacaoRoutes.js", {
    "../middleware/authUser": { authUser: auth },
    "../middleware/exigePermissao": {
      exigePermissao: () => (req, res, next) => next(),
    },
    "../services/importacao/modelos": B,
    "../services/importacao/servico": S,
    "../services/importacao/operacoes": { instancia: () => processor },
  });
  const CC = load("backend/controllers/clienteController.js", {
    "../models": m,
    "../services/buscaItens": {
      ampliarBuscaComercial: async (Model, where) => where,
      condicaoBuscaCampos: () => null,
    },
  });
  const app = express();
  app.use(express.json());
  app.get("/api/clientes", auth, CC.getAllClientes);
  app.get("/api/dashboard/resumo", auth, C.resumo);
  app.use("/api/clientes/importacao", R.criarRotas("clientes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(async () => {
    await processor.parar();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.close();
  });
  async function api(url, { body, method, empresa = 1, form } = {}) {
    const r = await fetch("http://127.0.0.1:" + server.address().port + url, {
      method: method || (form || body ? "POST" : "GET"),
      headers: {
        ...(empresa ? { "x-empresa": String(empresa) } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: form || (body && JSON.stringify(body)),
    });
    return { status: r.status, body: await r.json(), headers: r.headers };
  }
  async function analisar(rows, { ext = "csv" } = {}) {
    const XLSX = require("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Clientes");
    const bytes =
      ext === "csv"
        ? XLSX.utils.sheet_to_csv(wb.Sheets.Clientes, { FS: ";" })
        : XLSX.write(wb, { type: "buffer", bookType: ext });
    const form = new FormData();
    form.append("arquivo", new Blob([bytes]), "clientes." + ext);
    return api("/api/clientes/importacao/analisar", { form });
  }
  async function concluir(token, escolhas = {}) {
    const j = await processor.iniciar(1, 1, token, escolhas);
    for (let i = 0; i < 10; i++) {
      await processor.executarUma();
      const r = await processor.obter(1, j.id);
      if (!["pendente", "processando"].includes(r.estado)) return r;
    }
    throw Error("Operação não concluiu");
  }
  return { db, m, I, B, S, CP, processor, api, analisar, concluir, cacheStore };
}
module.exports = { fixture, load, root };
