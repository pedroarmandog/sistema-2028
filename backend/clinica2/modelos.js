"use strict";
const { DataTypes: D } = require("sequelize");
const cache = new WeakMap();
function modelos(db) {
  if (cache.has(db)) return cache.get(db);
  const define = (name, fields, indexes = []) =>
    db.models[name] ||
    db.define(
      name,
      {
        id: { type: D.STRING(36), primaryKey: true },
        empresa_id: { type: D.INTEGER, allowNull: false },
        ...fields,
      },
      {
        tableName: "clinica2_" + name.replace("Clinica2", "").toLowerCase(),
        timestamps: true,
        indexes: [{ fields: ["empresa_id"] }, ...indexes].map((x, i) => ({
          ...x,
          name: "cl2_" + name.replace("Clinica2", "").toLowerCase() + "_" + i,
        })),
      },
    );
  const common = {
    pet_id: { type: D.INTEGER, allowNull: false },
    agendamento_id: { type: D.INTEGER, allowNull: false },
  };
  const Controle = define(
    "Clinica2Controle",
    {
      ...common,
      versao: { type: D.INTEGER, allowNull: false, defaultValue: 1 },
      estado: {
        type: D.STRING(24),
        allowNull: false,
        defaultValue: "rascunho",
      },
      profissional_id: D.INTEGER,
      autor_id: D.INTEGER,
      finalizado_em: D.DATE,
      chave: { type: D.STRING(100), allowNull: false },
    },
    [
      { unique: true, fields: ["empresa_id", "agendamento_id"] },
      { unique: true, fields: ["empresa_id", "chave"] },
      { fields: ["empresa_id", "pet_id", "estado"] },
    ],
  );
  const Indice = define(
    "Clinica2Indice",
    {
      ...common,
      controle_id: D.STRING(36),
      tipo: { type: D.STRING(32), allowNull: false },
      estado: { type: D.STRING(24), allowNull: false },
      versao: { type: D.INTEGER, allowNull: false, defaultValue: 1 },
      profissional_id: D.INTEGER,
      data: { type: D.DATE, allowNull: false },
      proxima_data: D.DATEONLY,
      comunicacao_data: D.DATEONLY,
      registro_ref: D.STRING(180),
      posicao: D.INTEGER,
      agendamento_vinculado_id: D.INTEGER,
      origem: { type: D.STRING(24), defaultValue: "clinica2" },
      chave: D.STRING(100),
    },
    [
      { fields: ["empresa_id", "pet_id", "data"] },
      { fields: ["empresa_id", "agendamento_vinculado_id"] },
      { fields: ["empresa_id", "tipo", "estado", "proxima_data"] },
      { unique: true, fields: ["empresa_id", "chave"] },
    ],
  );
  const Cadastro = define(
    "Clinica2Cadastro",
    {
      tipo: { type: D.STRING(30), allowNull: false },
      nome: { type: D.STRING(180), allowNull: false },
      chave: D.STRING(100),
      ativo: { type: D.BOOLEAN, defaultValue: true },
      versao: { type: D.INTEGER, defaultValue: 1 },
      dados: { type: D.JSON, defaultValue: {} },
    },
    [
      { unique: true, fields: ["empresa_id", "tipo", "chave"] },
      { fields: ["empresa_id", "tipo", "ativo"] },
    ],
  );
  const Autor = define(
    "Clinica2Autor",
    {
      usuario_id: { type: D.INTEGER, allowNull: false },
      profissional_id: { type: D.INTEGER, allowNull: false },
      uf: { type: D.STRING(2), allowNull: false },
      ativo: { type: D.BOOLEAN, defaultValue: true },
    },
    [{ unique: true, fields: ["empresa_id", "usuario_id"] }],
  );
  const Config = define(
    "Clinica2Config",
    {
      versao: { type: D.INTEGER, defaultValue: 1 },
      dados: {
        type: D.JSON,
        defaultValue: { menuVisivel: true, automacoes: false },
      },
    },
    [{ unique: true, fields: ["empresa_id"] }],
  );
  const Documento = define(
    "Clinica2Documento",
    {
      ...common,
      registro_id: D.STRING(36),
      tipo: D.STRING(32),
      chave: { type: D.STRING(100), allowNull: false },
      snapshot: { type: D.JSON, allowNull: false },
      arquivo: { type: D.STRING(500), allowNull: false },
      sha256: { type: D.STRING(64), allowNull: false },
      compartilhado: { type: D.BOOLEAN, defaultValue: false },
      profissional_id: D.INTEGER,
      autor_id: D.INTEGER,
    },
    [
      { unique: true, fields: ["empresa_id", "chave"] },
      { fields: ["empresa_id", "pet_id", "compartilhado"] },
    ],
  );
  const Auditoria = define(
    "Clinica2Auditoria",
    {
      referencia: { type: D.STRING(100), allowNull: false },
      acao: { type: D.STRING(40), allowNull: false },
      autor_id: D.INTEGER,
      dados: { type: D.JSON, allowNull: false },
    },
    [{ fields: ["empresa_id", "referencia", "createdAt"] }],
  );
  const m = { Controle, Indice, Cadastro, Autor, Config, Documento, Auditoria };
  cache.set(db, m);
  return m;
}
async function preparar(db) {
  const m = modelos(db);
  for (const model of Object.values(m)) await model.sync();
  return m;
}
module.exports = { modelos, preparar };
