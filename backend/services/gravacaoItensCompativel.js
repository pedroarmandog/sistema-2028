"use strict";
// A referência principal da foto já existe nos bancos legados. Apenas o mapa
// opcional de variantes pode faltar durante a atualização gradual do schema.
async function camposGravacao(Model, dados) {
  if (!Object.hasOwn(dados, "imagemVersoes")) return dados;
  const colunas = await Model.sequelize
    .getQueryInterface()
    .describeTable(Model.getTableName());
  if (Object.hasOwn(colunas, "imagemVersoes")) return dados;
  const copia = { ...dados };
  delete copia.imagemVersoes;
  return copia;
}
module.exports = { camposGravacao };
