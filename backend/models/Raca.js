const { DataTypes } = require("sequelize");
const { sequelize } = require("./Cliente");

const Raca = sequelize.define(
  "Raca",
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
    },
    tipo: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Espécie: Canina, Felina, etc.",
    },
  },
  {
    tableName: "racas",
    timestamps: true,
    indexes: [
      {
        name: "idx_raca_nome_tipo",
        fields: ["empresa_id", "nome", "tipo"],
        unique: true,
      },
    ],
  },
);

module.exports = Raca;
