"use strict";
const { DataTypes } = require("sequelize");
async function preparar(Produto) {
  const qi = Produto.sequelize.getQueryInterface(),
    tabela = Produto.getTableName();
  const colunas = await qi.describeTable(tabela);
  if (!colunas.empresa_id || !colunas.imagem)
    throw Error(
      "Pré-requisito: a tabela de itens deve possuir empresa_id e imagem. Nenhuma atribuição de empresa será feita por este script.",
    );
  if (colunas.imagemVersoes) return { tabela, criada: false };
  await qi.addColumn(tabela, "imagemVersoes", {
    type: DataTypes.JSON,
    allowNull: true,
  });
  const depois = await qi.describeTable(tabela);
  if (!depois.imagemVersoes)
    throw Error("Não foi possível confirmar a coluna imagemVersoes.");
  return { tabela, criada: true };
}
if (require.main === module) {
  require("dotenv").config();
  const Produto = require("../models/Produto");
  preparar(Produto)
    .then((r) => console.log("IMAGENS_PRODUTOS_PREPARADAS:", JSON.stringify(r)))
    .catch((e) => {
      console.error("Preparação não concluída:", e.message);
      process.exitCode = 1;
    })
    .finally(() => Produto.sequelize.close());
}
module.exports = { preparar };
