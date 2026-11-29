"use strict";
const { DataTypes: D } = require("sequelize");
module.exports = function modelos(db) {
  const opts = { timestamps: false };
  const Estado =
    db.models.CodigoComercialEstado ||
    db.define(
      "CodigoComercialEstado",
      {
        chave: { type: D.STRING(60), primaryKey: true },
        valor: { type: D.STRING(100), allowNull: false },
      },
      { ...opts, tableName: "codigos_comerciais_estado" },
    );
  const Sequencia =
    db.models.CodigoComercialSequencia ||
    db.define(
      "CodigoComercialSequencia",
      {
        empresa_id: { type: D.INTEGER, primaryKey: true },
        categoria: { type: D.STRING(40), primaryKey: true },
        ultimo: { type: D.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      },
      { ...opts, tableName: "codigos_comerciais_sequencias" },
    );
  const Registro =
    db.models.CodigoComercialRegistro ||
    db.define(
      "CodigoComercialRegistro",
      {
        empresa_id: { type: D.INTEGER, primaryKey: true },
        categoria: { type: D.STRING(40), primaryKey: true },
        registro_id: { type: D.STRING(255), primaryKey: true },
        codigo: { type: D.BIGINT.UNSIGNED, allowNull: false },
      },
      {
        ...opts,
        tableName: "codigos_comerciais_registros",
        indexes: [
          {
            name: "uq_codigo_comercial_empresa_categoria",
            unique: true,
            fields: ["empresa_id", "categoria", "codigo"],
          },
        ],
      },
    );
  return { Estado, Sequencia, Registro };
};
