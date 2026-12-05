"use strict";
const { DataTypes: D } = require("sequelize"),
  V = require("./validacao");
function modelos(db) {
  const emp = () => ({ type: D.INTEGER, allowNull: false }),
    j = () => ({ type: D.JSON, allowNull: false, defaultValue: {} }),
    id = () => ({ type: D.STRING(64), primaryKey: true, defaultValue: V.uuid });
  const define = (n, a, ix = []) =>
    db.models["Relacionamento" + n] ||
    db.define("Relacionamento" + n, a, {
      tableName: "relacionamento_" + n.toLowerCase(),
      indexes: ix,
    });
  return {
    Config: define("Config", {
      empresa_id: { ...emp(), primaryKey: true },
      ativo: { type: D.BOOLEAN, defaultValue: false },
      dados: j(),
    }),
    Segmentacao: define(
      "Segmentacao",
      {
        id: id(),
        empresa_id: emp(),
        usuario_id: emp(),
        nome: { type: D.STRING(160), allowNull: false },
        filtros: j(),
        dados: j(),
      },
      [{ fields: ["empresa_id", "createdAt"] }],
    ),
    Campanha: define(
      "Campanha",
      {
        id: id(),
        empresa_id: emp(),
        campanha_id: { type: D.INTEGER, allowNull: false },
        usuario_id: emp(),
        chave: { type: D.STRING(100), allowNull: false },
        segmentacao_id: { type: D.STRING(64), allowNull: false },
        estado: { type: D.STRING(30), defaultValue: "rascunho" },
        versao: { type: D.INTEGER, defaultValue: 1 },
        aprovador_id: { type: D.INTEGER, allowNull: true },
        aprovada_hash: { type: D.STRING(64), allowNull: true },
        dados: j(),
      },
      [
        { unique: true, fields: ["empresa_id", "chave"] },
        { unique: true, fields: ["campanha_id"] },
        { fields: ["empresa_id", "estado"] },
      ],
    ),
    Evento: define(
      "Evento",
      {
        id: id(),
        empresa_id: emp(),
        chave: { type: D.STRING(160), allowNull: false },
        tipo: { type: D.STRING(40), allowNull: false },
        referencia: { type: D.STRING(64), allowNull: false },
        estado: { type: D.STRING(25), defaultValue: "pendente" },
        dados: j(),
        envio_id: { type: D.INTEGER, allowNull: true },
      },
      [
        { unique: true, fields: ["empresa_id", "chave"] },
        { fields: ["empresa_id", "estado", "createdAt"] },
      ],
    ),
    Auditoria: define(
      "Auditoria",
      {
        id: id(),
        empresa_id: emp(),
        usuario_id: { type: D.INTEGER, allowNull: true },
        acao: { type: D.STRING(60), allowNull: false },
        referencia: { type: D.STRING(64), allowNull: true },
        dados: j(),
      },
      [{ fields: ["empresa_id", "createdAt"] }],
    ),
  };
}
async function preparar(db) {
  const m = modelos(db),
    q = db.getQueryInterface();
  for (const M of Object.values(m)) {
    const names = await q.showAllTables();
    if (names.some((n) => String(n) === M.getTableName())) {
      const cols = await q.describeTable(M.getTableName());
      if (Object.keys(M.rawAttributes).some((k) => !Object.hasOwn(cols, k)))
        throw Error("Estrutura existente incompatível: " + M.getTableName());
    } else await M.sync();
    const indexes = await q.showIndex(M.getTableName());
    for (const ix of M.options.indexes || []) {
      const fields = ix.fields.map((x) =>
        typeof x === "string" ? x : x.name || x.attribute,
      );
      if (
        !indexes.some(
          (x) =>
            (!ix.unique || x.unique) &&
            JSON.stringify((x.fields || []).map((f) => f.attribute)) ===
              JSON.stringify(fields),
        )
      )
        await q.addIndex(M.getTableName(), fields, {
          unique: !!ix.unique,
          name: ix.name,
        });
    }
  }
  return Object.keys(m);
}
module.exports = { modelos, preparar };
