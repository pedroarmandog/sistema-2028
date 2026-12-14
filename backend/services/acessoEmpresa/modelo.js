"use strict";
const { DataTypes } = require("sequelize");
const estados = new WeakMap();
function estado(db) {
  if (!estados.has(db)) {
    const Modelo =
      db.models.EmpresaPainelVinculo ||
      db.define(
        "EmpresaPainelVinculo",
        {
          painel_id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            allowNull: false,
          },
          empresa_id: {
            type: DataTypes.INTEGER,
            unique: true,
            allowNull: false,
          },
          admin_id: { type: DataTypes.INTEGER, allowNull: true },
        },
        { tableName: "empresa_painel_vinculos", timestamps: true },
      );
    estados.set(db, { Modelo, pronto: null });
  }
  return estados.get(db);
}
async function preparar(db) {
  const e = estado(db);
  e.pronto ??= e.Modelo.sync().catch((err) => {
    e.pronto = null;
    throw err;
  });
  await e.pronto;
  return e.Modelo;
}
module.exports = { preparar };
