"use strict";
const { DataTypes: D } = require("sequelize");
module.exports = (db) =>
  db.models.RegraComissaoProfissional ||
  db.define(
    "RegraComissaoProfissional",
    {
      id: { type: D.INTEGER, primaryKey: true, autoIncrement: true },
      empresa_id: { type: D.INTEGER, allowNull: false },
      perfilProdutoId: {
        type: D.INTEGER,
        allowNull: false,
        field: "perfil_produto_id",
        references: { model: "perfis_comissao", key: "id" },
        onDelete: "RESTRICT",
      },
      profissionalId: {
        type: D.INTEGER,
        allowNull: false,
        field: "profissional_id",
        references: { model: "profissionais", key: "id" },
        onDelete: "RESTRICT",
      },
      percentual: { type: D.DECIMAL(5, 2), allowNull: false },
      ativo: { type: D.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "comissao_regras_profissionais",
      timestamps: true,
      indexes: [
        {
          name: "comissao_regra_empresa_perfil_prof_uq",
          unique: true,
          fields: ["empresa_id", "perfil_produto_id", "profissional_id"],
        },
      ],
    },
  );
