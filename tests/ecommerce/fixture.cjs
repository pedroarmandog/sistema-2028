"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  { createRequire } = require("node:module"),
  { Sequelize, DataTypes: D } = require("sequelize");
function model(name, db) {
  const file = path.resolve("backend/models/" + name + ".js"),
    module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    module,
    exports: module.exports,
    require: (n) =>
      n === "./Cliente" ? { sequelize: db } : createRequire(file)(n),
    console,
    Buffer,
    process,
  });
  return module.exports;
}
async function fixture(t) {
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    dialectModule: require("../helpers/sqlite-caixa"),
  });
  const tx = db.transaction.bind(db);
  let queue = Promise.resolve();
  db.transaction = (...a) => {
    const p = queue.then(() => tx(...a));
    queue = p.catch(() => {});
    return p;
  };
  const ERP = {
    sequelize: db,
    Produto: model("Produto", db),
    Venda: model("Venda", db).Venda,
    HistoricoEstoque: model("HistoricoEstoque", db),
    ContaReceber: model("ContaReceber", db),
    Empresa: db.define("Empresa", {
      nome: D.STRING,
      cnpj: D.STRING,
      email: D.STRING,
      telefone: D.STRING,
      endereco: D.JSON,
      logo: D.STRING,
    }),
    EmpresaPainel: db.define("EmpresaPainel", {
      nome_fantasia: D.STRING,
      cnpj: D.STRING,
    }),
  };
  const m = require("../../backend/ecommerce/modelos").modelos(db);
  let now = new Date("2026-11-28T12:00:00Z");
  const s = require("../../backend/ecommerce/servico").criar({
    ERP,
    m,
    agora: () => now,
    notificar: async () => {},
    secret: "a".repeat(40),
  });
  require("../../backend/ecommerce/estoque").instalar(s, async () => true);
  await db.sync();
  t.after(() => db.close());
  await ERP.Empresa.bulkCreate([
    { id: 1, nome: "Loja Um", cnpj: "11111111111111" },
    { id: 2, nome: "Loja Dois", cnpj: "22222222222222" },
  ]);
  await ERP.Produto.bulkCreate([
    {
      id: "kg",
      empresa_id: 1,
      nome: "Ração",
      preco: 19.9,
      custoBase: 10,
      estoqueAtual: 15,
      unidade: "KG",
      tipo: "produto",
    },
    {
      id: "un",
      empresa_id: 1,
      nome: "Brinquedo",
      preco: 30,
      estoqueAtual: 2,
      unidade: "UN",
      tipo: "produto",
    },
    {
      id: "outro",
      empresa_id: 2,
      nome: "Privado",
      preco: 100,
      estoqueAtual: 3,
      tipo: "produto",
    },
  ]);
  for (const emp of [1, 2]) {
    let r = await s.contratar(emp, { slug: "loja-" + emp }, "admin");
    r = await s.guardar(
      emp,
      {
        versao: r.versao,
        dados: {
          ...r.rascunho,
          nome: "Loja " + emp,
          whatsapp: "5531999999999",
          privacidade: "Dados usados para atender seu pedido.",
          politicas: "Trocas por contato com a loja.",
          entrega: true,
          retirada: true,
          pagamentos: ["retirada", "entrega"],
          frete: 5,
        },
      },
      "gestor",
    );
    await s.publicar(emp, "gestor");
  }
  await s.publicarProduto(1, "kg", { ativo: true }, "gestor");
  await s.publicarProduto(1, "un", { ativo: true }, "gestor");
  const body = (q = 0.25, chave = "pedido_teste_123456") => ({
    chave,
    itens: [{ id: "kg", quantidade: q }],
    cliente: { nome: "Cliente Teste", telefone: "31999999999" },
    modalidade: "retirada",
    forma: "retirada",
  });
  return { s, ERP, m, db, body, clock: (d) => (now = d) };
}

module.exports = { fixture };
