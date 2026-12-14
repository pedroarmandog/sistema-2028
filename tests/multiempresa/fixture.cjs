"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module"),
  express = require("express"),
  jwt = require("jsonwebtoken"),
  { Sequelize, DataTypes: D } = require("sequelize");
async function fixture(t, { sessoesReais = false, modulosAusentes = [], somenteModelos = false } = {}) {
  const root = path.resolve(__dirname, "../.."),
    db = new Sequelize({
      dialect: "sqlite",
      storage: ":memory:",
      logging: false,
      dialectModule: require("./sqlite.cjs"),
    }),
    ERP = { sequelize: db },
    cache = new Map(),
    secret = "teste-multiempresa-isolado-sem-producao-2026-32";
  const quiet = { log() {}, error() {}, warn() {}, debug() {} };
  const processTeste = {
    ...process,
    env: {
      ...process.env,
      JWT_USER_SECRET: secret,
      JWT_SECRET: "admin-isolado-outro-segredo-2026-mais32",
      NODE_ENV: "test",
    },
  };
  function load(file) {
    file = path.resolve(root, file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const real = createRequire(file);
    // Validador de bytes usa import() ESM; execute a implementação real fora da VM.
    if (file === path.join(root, "backend/services/midias/validar.js")) {
      module.exports = real(file);
      return module.exports;
    }
    if (file.endsWith(".json")) {
      module.exports = JSON.parse(fs.readFileSync(file, "utf8"));
      return module.exports;
    }
    let src = fs.readFileSync(file, "utf8");
    if (file === path.join(root, "backend/models/Cliente.js"))
      src =
        'const {DataTypes}=require("sequelize");const sequelize=__db;\n' +
        src.slice(src.indexOf("const Cliente = sequelize.define"));
    function req(name) {
      if (name === "node-cron")
        return { schedule: () => ({ stop() {}, start() {} }) };
      if (name.startsWith(".") || path.isAbsolute(name)) {
        let target = path.resolve(path.dirname(file), name),
          key = target.replace(/\.js$/, "");
        if (
          modulosAusentes.includes(
            path.relative(root, key).split(path.sep).join("/"),
          )
        ) {
          throw Object.assign(Error("Cannot find module '" + name + "'"), {
            code: "MODULE_NOT_FOUND",
          });
        }
        if (key === path.join(root, "backend/models")) return ERP;
        if (key === path.join(root, "backend/models/Cliente"))
          return { sequelize: db, Cliente: ERP.Cliente };
        if (key.startsWith(path.join(root, "backend/models/"))) {
          const n = path.basename(key);
          if (ERP[n])
            return [
              "Venda",
              "Agendamento",
              "Caixa",
              "MovimentoCaixa",
              "PagamentoCaixa",
              "Profissional",
              "Orcamento",
            ].includes(n)
              ? { [n]: ERP[n] }
              : ERP[n];
        }
        if (
          !sessoesReais &&
          key === path.join(root, "backend/controllers/acessosController")
        )
          return {
            SESSAO_TIMEOUT_MS: 30 * 86400000,
            atualizarAtividade: async () => {},
            registrarSessao: async () => {},
            verificarLimiteAcessos: async () => ({ permitido: true }),
            heartbeatSessao: async () => ({ ativa: true }),
            encerrarSessaoPorToken: async () => {},
          };
        if (
          ["whatsappService", "whatsappQueue", "marketingScheduler"].some(
            (n) => key === path.join(root, "backend/services/" + n),
          )
        )
          return new Proxy({}, { get: () => async () => null });
        if (key === path.join(root, "backend/services/pushNotificationService"))
          return { notificarEmpresa: async () => {} };
        if (fs.existsSync(target) && fs.statSync(target).isDirectory())
          target = path.join(target, "index.js");
        else if (!path.extname(target)) target += ".js";
        if (
          fs.existsSync(target) &&
          target.startsWith(path.join(root, "backend"))
        )
          return load(target);
      }
      return real(name);
    }
    vm.runInNewContext(
      src,
      {
        module,
        exports: module.exports,
        require: req,
        __dirname: path.dirname(file),
        __filename: file,
        __db: db,
        process: processTeste,
        console: quiet,
        Buffer,
        URL,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        setImmediate,
        clearImmediate,
        setInterval: () => 0,
        clearInterval: () => {},
        fetch,
        structuredClone,
        AbortSignal,
      },
      { filename: file },
    );
    return module.exports;
  }
  // Carregamento das definições reais de models, substituindo apenas a conexão por SQLite.
  ERP.Cliente = load("backend/models/Cliente.js").Cliente;
  for (const n of [
    "Admin",
    "Empresa",
    "EmpresaPainel",
    "Usuario",
    "SessaoAtiva",
    "Produto",
    "Pet",
    "Agendamento",
    "Venda",
    "Orcamento",
    "Caixa",
    "MovimentoCaixa",
    "PagamentoCaixa",
    "Profissional",
    "Fornecedor",
    "ContaReceber",
    "Entrada",
    "Saida",
    "HistoricoEstoque",
    "GrupoCliente",
    "Porte",
    "Pelagem",
    "Raca",
    "Box",
    "Agrupamento",
    "PerfilCliente",
    "PerfilProduto",
    "DescontoRelacao",
    "Periodicidade",
    "CategoriaFinanceira",
    "UserFilter",
    "MensagemAutomatica",
    "EnvioAgendado",
    "LogEnvio",
    "ProdutoLembreteRecorrente",
    "PushSubscription",
  ]) {
    let m = load("backend/models/" + n + ".js");
    if (m?.[n]) m = m[n];
    else if (typeof m === "function" && !m.findAll) m = m(db);
    ERP[n] = m;
  }
  ERP.Cliente.hasMany(ERP.Pet, { as: "pets", foreignKey: "cliente_id" });
  ERP.Pet.belongsTo(ERP.Cliente, { as: "cliente", foreignKey: "cliente_id" });
  ERP.Cliente.hasMany(ERP.Venda, { as: "vendas", foreignKey: "clienteId" });
  const B = load("backend/services/importacao/modelos.js");
  load("backend/services/multiempresa/catalogos.js").modelo(db);
  await db.sync();
  t.after(() => db.close());
  for (const id of [1, 2, 3]) {
    await ERP.Empresa.create({
      id,
      nome: "Empresa " + id,
      cnpj: String(id).repeat(14),
      ativo: true,
      ativa: true,
    });
    if (sessoesReais)
      await ERP.EmpresaPainel.create({
        id,
        nome_fantasia: "Empresa " + id,
        cnpj: String(id).repeat(14),
        status: "ATIVO",
        data_vencimento: "2099-12-31",
        limite_acessos: 3,
      });
    await ERP.Usuario.create({
      id,
      nome: "Gestor " + id,
      usuario: "gestor" + id,
      senha: "senha-teste-" + id,
      empresas: [id],
      grupoUsuario: "Acesso Total",
      ativo: true,
    });
    await ERP.Cliente.create({
      id,
      nome: "Tutor exclusivo " + id,
      empresa_id: id,
    });
    await ERP.Produto.create({
      id: "produto-" + id,
      nome: "Produto exclusivo " + id,
      tipo: "produto",
      preco: 19.9,
      custoBase: 5,
      estoqueAtual: 15,
      unidade: "KG",
      empresa_id: id,
    });
    await ERP.Pet.create({
      id,
      nome: "Pet exclusivo " + id,
      cliente_id: id,
      empresa_id: id,
      ativo: true,
    });
  }
  if (somenteModelos) return { db, ERP, B, load, secret };
  const app = express();
  app.use(express.json());
  app.use(require("cookie-parser")());
  const auth = load("backend/middleware/authUser.js");
  for (const [base, file] of [
    ["grupos-clientes", "grupoCliente"],
    ["centros", "centro"],
    ["clientes", "cliente"],
    ["pets", "pet"],
    ["itens", "item"],
    ["caixa", "caixa"],
    ["movimentos-caixa", "movimentoCaixa"],
    ["usuarios", "usuario"],
    ["user-filters", "userFilter"],
    ["unidades", "unidade"],
    ["marcas", "marcas"],
    ["tipo-entradas", "tipoEntradas"],
    ["pet-tags", "petTags"],
    ["vendas", "venda"],
    ["contas-receber", "contaReceber"],
    ["dashboard", "dashboard"],
    ["painel-financeiro", "painelFinanceiro"],
    ["posicao-caixa", "posicaoCaixa"],
    ["vacinas", "vacina"],
    ["servicos", "servico"],
    ["relatorios", "relatorios"],
    ["push", "pushNotification"],
    ["sessoes", "sessao"],
  ])
    app.use("/api/" + base, load("backend/routes/" + file + "Routes.js"));
  app.use(
    "/api/editar-produto",
    load("backend/routes/precosAlteradosRoutes.js"),
  );
  app.use(
    "/api/entrada",
    load("backend/entrada-mercadoria/runtime/routes/entradaRouter.js"),
  );
  app.use("/api", load("backend/routes/configuracoesDispositivoRoutes.js"));
  const adm = load("backend/middleware/authAdmin.js");
  app.get("/api/teste-admin/empresas", adm.authAdmin, async (req, res) =>
    res.json(await ERP.Empresa.findAll({ attributes: ["id", "nome"] })),
  );
  const srv = app.listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        srv.closeAllConnections();
        srv.close(r);
      }),
  );
  const origin = "http://127.0.0.1:" + srv.address().port,
    tokens = {};
  for (const id of [1, 2, 3])
    tokens[id] = jwt.sign(
      { id, empresaId: id, grupoUsuario: "Acesso Total" },
      secret,
      { expiresIn: "1h" },
    );
  async function api(emp, p, method = "GET", body, headers = {}) {
    const r = await fetch(origin + p, {
      method,
      headers: {
        ...(emp ? { Authorization: "Bearer " + tokens[emp] } : {}),
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: r.status, body: data, headers: r.headers };
  }
  return { app, db, ERP, B, load, api, tokens, secret, origin };
}
module.exports = { fixture };
