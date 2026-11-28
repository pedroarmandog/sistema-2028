const { DataTypes } = require("sequelize");
const { sequelize } = require("./Cliente");

const Porte = sequelize.define(
  "Porte",
  {
    empresa_id: { type: DataTypes.INTEGER, allowNull: true },
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    nome: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: false,
    },
    descricao: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
  },
  {
    tableName: "portes",
    indexes: [{ unique: true, fields: ["empresa_id", "nome"] }],
    timestamps: true,
  },
);

module.exports = Porte;
