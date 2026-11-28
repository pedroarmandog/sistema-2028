"use strict";
const { DataTypes: D } = require("sequelize");
function modelos(db) {
  const str = (n) => ({ type: D.STRING(n), allowNull: false }),
    json = () => ({ type: D.JSON, allowNull: false, defaultValue: {} }),
    emp = () => ({ type: D.INTEGER, allowNull: false });
  const uuid = () => ({ ...str(36), primaryKey: true }),
    money = () => ({
      type: D.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0,
    });
  const define = (n, a, indexes = []) =>
    db.models["Ecom" + n] ||
    db.define("Ecom" + n, a, { tableName: "ecom_" + n.toLowerCase(), indexes });
  const tenant = { empresa_id: emp() };
  const m = {};
  m.Loja = define("Loja", {
    empresa_id: { ...emp(), primaryKey: true },
    slug: { ...str(80), unique: true },
    estado: { ...str(24), defaultValue: "configurando" },
    plano: { ...str(24), defaultValue: "erp_ecommerce" },
    modelo: { ...str(24), defaultValue: "loja" },
    rascunho: json(),
    publicado: { type: D.JSON },
    versao: { type: D.INTEGER, defaultValue: 0 },
    reserva_minutos: { type: D.INTEGER, defaultValue: 30 },
    demo: { type: D.BOOLEAN, defaultValue: false },
  });
  m.Categoria = define(
    "Categoria",
    {
      id: uuid(),
      ...tenant,
      nome: str(120),
      slug: str(100),
      ordem: { type: D.INTEGER, defaultValue: 0 },
      imagem: { type: D.STRING(300) },
    },
    [{ unique: true, fields: ["empresa_id", "slug"] }],
  );
  m.Publicacao = define(
    "Publicacao",
    {
      id: uuid(),
      ...tenant,
      produto_id: str(64),
      canal: { ...str(30), defaultValue: "loja" },
      ativo: { type: D.BOOLEAN, defaultValue: false },
      nome: { type: D.STRING(200) },
      busca: { type: D.STRING(500) },
      descricao: { type: D.TEXT },
      categoria_id: { type: D.STRING(36) },
      galeria: { type: D.JSON, defaultValue: [] },
      usar_imagem_erp: { type: D.BOOLEAN, defaultValue: true },
      preco: { type: D.DECIMAL(14, 2) },
      promocao: { type: D.DECIMAL(14, 2) },
      inicio: { type: D.DATE },
      fim: { type: D.DATE },
      destaque: { type: D.BOOLEAN, defaultValue: false },
    },
    [
      { unique: true, fields: ["empresa_id", "produto_id", "canal"] },
      { fields: ["empresa_id", "ativo", "categoria_id"] },
    ],
  );
  m.Pedido = define(
    "Pedido",
    {
      id: uuid(),
      ...tenant,
      chave: str(100),
      hash: str(64),
      token_hash: str(64),
      conta_id: { type: D.STRING(36) },
      estado: { ...str(24), defaultValue: "aguardando" },
      pagamento: { ...str(24), defaultValue: "pendente" },
      entrega: { ...str(24), defaultValue: "aguardando" },
      dados: json(),
      itens: { type: D.JSON, allowNull: false },
      total: money(),
      desconto: money(),
      frete: money(),
      cupom_id: { type: D.STRING(36) },
      expira: { type: D.DATE, allowNull: false },
      venda_id: { type: D.INTEGER },
      receber_id: { type: D.INTEGER },
      demo: { type: D.BOOLEAN, defaultValue: false },
    },
    [
      { unique: true, fields: ["empresa_id", "chave"] },
      { fields: ["empresa_id", "estado", "createdAt"] },
      { fields: ["empresa_id", "conta_id"] },
    ],
  );
  m.Reserva = define(
    "Reserva",
    {
      id: uuid(),
      ...tenant,
      pedido_id: str(36),
      produto_id: str(64),
      quantidade: { type: D.DECIMAL(15, 3), allowNull: false },
      expira: { type: D.DATE, allowNull: false },
      ativa: { type: D.BOOLEAN, defaultValue: true },
    },
    [
      { unique: true, fields: ["pedido_id", "produto_id"] },
      { fields: ["empresa_id", "produto_id", "ativa", "expira"] },
    ],
  );
  m.Cupom = define(
    "Cupom",
    {
      id: uuid(),
      ...tenant,
      codigo: str(50),
      dados: json(),
      ativo: { type: D.BOOLEAN, defaultValue: true },
    },
    [{ unique: true, fields: ["empresa_id", "codigo"] }],
  );
  m.Conta = define(
    "Conta",
    {
      id: uuid(),
      ...tenant,
      email: str(200),
      senha: str(200),
      nome: str(150),
      dados: json(),
      ativo: { type: D.BOOLEAN, defaultValue: true },
    },
    [{ unique: true, fields: ["empresa_id", "email"] }],
  );
  m.Sessao = define("Sessao", {
    id: uuid(),
    ...tenant,
    conta_id: str(36),
    hash: { ...str(64), unique: true },
    expira: { type: D.DATE, allowNull: false },
  });
  m.Token = define("Token", {
    id: uuid(),
    ...tenant,
    conta_id: str(36),
    hash: { ...str(64), unique: true },
    expira: { type: D.DATE, allowNull: false },
    usado: { type: D.BOOLEAN, defaultValue: false },
  });
  m.Dominio = define("Dominio", {
    id: uuid(),
    ...tenant,
    ativo: { type: D.BOOLEAN, defaultValue: true, allowNull: false },
    host: { ...str(200), unique: true },
    desafio: str(64),
    verificado: { type: D.BOOLEAN, defaultValue: false },
    https: { type: D.BOOLEAN, defaultValue: false },
    verificado_em: { type: D.DATE },
    principal: { type: D.BOOLEAN, defaultValue: false },
  });
  m.Evento = define(
    "Evento",
    {
      id: { type: D.INTEGER, primaryKey: true, autoIncrement: true },
      ...tenant,
      ator: str(80),
      acao: str(80),
      alvo: str(100),
      dados: json(),
    },
    [{ fields: ["empresa_id", "createdAt"] }],
  );
  m.Revisao = define(
    "Revisao",
    { id: uuid(), ...tenant, versao: { type: D.INTEGER }, dados: json() },
    [{ fields: ["empresa_id", "createdAt"] }],
  );
  return m;
}
async function migrar(db) {
  const m = modelos(db);
  for (const M of Object.values(m)) await M.sync();
  return m;
}
module.exports = { modelos, migrar };
