"use strict";
const { Sequelize, DataTypes: D } = require("sequelize"),
  express = require("express"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  { createRequire } = require("node:module");
const root = path.resolve(__dirname, "../..");
function load(file, stubs) {
  const p = path.join(root, file),
    mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(p, "utf8"), {
    module: mod,
    exports: mod.exports,
    require: (n) => (Object.hasOwn(stubs, n) ? stubs[n] : createRequire(p)(n)),
    console: { log() {}, warn() {}, error() {}, debug() {} },
    Buffer,
    process,
    __dirname: path.dirname(p),
    setTimeout,
    clearTimeout,
  });
  return mod.exports;
}
async function fixture(t) {
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    dialectModule: require("./sqlite-teste.cjs"),
  });
  const Cliente = db.define("Cliente", {
    nome: D.STRING,
    empresa_id: D.INTEGER,
    grupo_cliente: D.STRING,
  });
  const Produto = load("backend/models/Produto.js", {
    "./Cliente": { sequelize: db },
  });
  const { Profissional } = load("backend/models/Profissional.js", {
    "./Cliente": { sequelize: db },
  });
  const { Venda } = load("backend/models/Venda.js", {
    "./Cliente": { sequelize: db },
  });
  const HistoricoEstoque = load("backend/models/HistoricoEstoque.js", {
    "./Cliente": { sequelize: db },
  });
  const PerfilComissao = require("../../backend/models/PerfilComissao")(db),
    Comissao = require("../../backend/models/Comissao")(db),
    RegraComissaoProfissional =
      require("../../backend/models/RegraComissaoProfissional")(db);
  const fields = {
    empresa_id: D.INTEGER,
    itens: D.JSON,
    situacao: D.STRING,
    estoqueProcessado: D.BOOLEAN,
  };
  const Entrada = db.define("Entrada", fields),
    Saida = db.define("Saida", fields);
  const m = {
    Produto,
    Profissional,
    Venda,
    HistoricoEstoque,
    PerfilComissao,
    Comissao,
    RegraComissaoProfissional,
    Cliente,
    Entrada,
    Saida,
  };
  await db.sync();
  const c = require("../../backend/services/comissoes").criar(m),
    stock = require("../../backend/services/estoqueFracionado").criar({
      ...m,
      comissoes: c,
    });
  const auth = (req, res, next) => {
    const emp = req.get("x-empresa");
    if (!emp) return res.sendStatus(401);
    req.user = { id: 1, empresaId: Number(emp) };
    next();
  };
  let imageGate = null;
  const controller = load("backend/controllers/comissaoController.js", {
    "../models": m,
    "../models/Profissional": { Profissional },
  });
  const itemRouter = load("backend/routes/itemRoutes.js", {
    "../models/Produto": Produto,
    "../models/Fornecedor": {},
    "../models/HistoricoEstoque": HistoricoEstoque,
    "../models": m,
    "../middleware/authUser": { authUser: auth },
    "./importacaoRoutes": { criarRotas: () => express.Router() },
    "../services/produtoImagens": {
      instancia: () => ({
        preparar: async (emp, img) => {
          if (imageGate) await imageGate();
          return { imagem: img };
        },
      }),
    },
  });
  const comissaoRouter = load("backend/routes/comissaoRoutes.js", {
    "../controllers/comissaoController": controller,
    "../middleware/authUser": { authUser: auth },
    "../models": m,
  });
  const relatorio = load("backend/routes/relatoriosRoutes.js", {
    "../models": m,
    "../models/Produto": Produto,
    "../models/Venda": { Venda },
    "../models/Cliente": { Cliente },
    "../models/Agendamento": {},
    "../models/Pet": {},
    "../middleware/authUser": { authUser: auth },
    "../services/identidadeEmpresaPDF": {
      carregarIdentidade: async () => ({
        empresa: { id: 1, nome: "Empresa de teste" },
        nomeEmpresa: "Empresa de teste",
      }),
      desenharLogo: () => {},
    },
  });
  const profissional = load("backend/controllers/profissionalController.js", {
    "../models": m,
    "../models/Profissional": { Profissional },
  });
  const perfilController = load(
    "backend/controllers/perfilComissaoController.js",
    { "../models": m },
  );
  const app = express();
  app.use(express.json());
  app.get("/api/profissionais/:id", auth, profissional.buscarProfissional);
  app.post("/api/profissionais", auth, profissional.criarProfissional);
  app.put("/api/profissionais/:id", auth, profissional.atualizarProfissional);
  app.delete("/api/perfis-comissao/:id", auth, perfilController.delete);
  app.use("/api/itens", itemRouter);
  app.use("/api/comissoes", comissaoRouter);
  app.use(
    "/api/entrada-legada",
    load("backend/entrada-mercadoria/runtime/routes/entradaRouter.js", {
      "../../../middleware/authUser": { authUser: auth },
      "../../../models": m,
    }),
  );
  app.use("/api/relatorios", relatorio);
  app.use(
    "/api",
    auth,
    require("../../backend/routes/movimentacoesEstoqueRoutes").criarRotas(m),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.close();
  });
  const call = async (url, method = "GET", body, emp = 1) => {
    const r = await fetch("http://127.0.0.1:" + server.address().port + url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(emp ? { "x-empresa": String(emp) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = r.headers.get("content-type")?.includes("json")
      ? await r.json()
      : Buffer.from(await r.arrayBuffer());
    return { status: r.status, body: data };
  };
  const product = (id = "p", empresa_id = 1, extra = {}) =>
    Produto.create({
      id,
      empresa_id,
      nome: "Produto teste",
      tipo: "produto",
      estoqueAtual: 50,
      preco: 100,
      unidade: "UN",
      ...extra,
    });
  return {
    db,
    m,
    c,
    stock,
    call,
    product,
    imageGate: (fn) => (imageGate = fn),
  };
}
module.exports = { fixture, load };
