"use strict";
const { DataTypes: D } = require("sequelize");
function modelos(db) {
  const str = (n) => ({ type: D.STRING(n), allowNull: false }),
    id = { ...str(64), primaryKey: true },
    emp = { type: D.INTEGER, allowNull: false };
  const define = (name, attrs, indexes = []) =>
    db.models["Connect" + name] ||
    db.define(
      "Connect" + name,
      Object.fromEntries(
        Object.entries(attrs).map(([key, value]) => [key, { ...value }]),
      ),
      { tableName: "connect_" + name.toLowerCase(), indexes },
    );
  const tenant = { empresa_id: emp, usuario_id: emp };
  return {
    Config: define("Config", {
      empresa_id: { ...emp, primaryKey: true },
      ativo: { type: D.BOOLEAN, defaultValue: false },
      scopes: { type: D.JSON, allowNull: false, defaultValue: [] },
      limite: { type: D.INTEGER, allowNull: false, defaultValue: 120 },
    }),
    Cliente: define(
      "Cliente",
      { id, nome: str(120), redirects: { type: D.JSON, allowNull: false } },
      [{ fields: ["createdAt"] }],
    ),
    Pedido: define(
      "Pedido",
      {
        id,
        cliente_id: str(64),
        dados: { type: D.JSON, allowNull: false },
        expira: { type: D.DATE, allowNull: false },
        usado: { type: D.BOOLEAN, defaultValue: false },
      },
      [{ fields: ["expira"] }],
    ),
    Conexao: define(
      "Conexao",
      {
        id,
        ...tenant,
        cliente_id: str(64),
        plataforma: str(120),
        scopes: { type: D.JSON, allowNull: false },
        revogada: { type: D.BOOLEAN, defaultValue: false },
        ultima: { type: D.DATE },
        consultas: { type: D.INTEGER, allowNull: false, defaultValue: 0 },
      },
      [{ fields: ["empresa_id", "usuario_id"] }],
    ),
    Codigo: define(
      "Codigo",
      {
        id,
        ...tenant,
        conexao_id: str(64),
        cliente_id: str(64),
        redirect: str(1000),
        challenge: str(128),
        expira: { type: D.DATE, allowNull: false },
        usado: { type: D.BOOLEAN, defaultValue: false },
      },
      [{ fields: ["expira"] }],
    ),
    Token: define(
      "Token",
      {
        id,
        ...tenant,
        conexao_id: str(64),
        cliente_id: str(64),
        emissor: str(300),
        audiencia: str(320),
        refresh_hash: { type: D.STRING(64), unique: true },
        refresh_expira: { type: D.DATE },
        expira: { type: D.DATE, allowNull: false },
        usado: { type: D.BOOLEAN, defaultValue: false },
      },
      [{ fields: ["empresa_id", "conexao_id"] }, { fields: ["expira"] }],
    ),
    Auditoria: define(
      "Auditoria",
      {
        id,
        ...tenant,
        conexao_id: str(64),
        ferramenta: str(90),
        resultado: str(40),
        duracao: { type: D.INTEGER },
        registros: { type: D.INTEGER },
      },
      [
        { fields: ["empresa_id", "createdAt"] },
        { fields: ["conexao_id", "createdAt"] },
      ],
    ),
    Limite: define(
      "Limite",
      {
        id,
        janela: { type: D.BIGINT, allowNull: false },
        usos: { type: D.INTEGER, allowNull: false, defaultValue: 0 },
      },
      [{ fields: ["updatedAt"] }],
    ),
  };
}
module.exports = { modelos };
