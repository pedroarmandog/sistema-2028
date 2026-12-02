"use strict";
async function preparar(db) {
  const models = {
    ...require("../connect/modelos").modelos(db),
    AcessoUsuario: require("../connect/acessosUsuarios").modelo(db),
  };
  for (const model of Object.values(models)) {
    const tables = await db.getQueryInterface().showAllTables();
    const name = model.getTableName();
    if (tables.some((t) => String(t) === name)) {
      const desc = await db.getQueryInterface().describeTable(name);
      if (Object.keys(model.rawAttributes).some((k) => !Object.hasOwn(desc, k)))
        throw Error(
          "Estrutura existente incompatível: " +
            name +
            ". Nenhuma alteração automática nessa tabela.",
        );
    } else await model.sync();
  }
  return Object.keys(models);
}
if (require.main === module) {
  require("dotenv").config();
  const { sequelize } = require("../models/Cliente");
  preparar(sequelize)
    .then((t) =>
      console.log(
        "PetHub Connect preparado: " +
          t.length +
          " tabelas próprias. Nenhum cadastro ou saldo alterado.",
      ),
    )
    .catch((e) => {
      console.error("Preparação Connect falhou:", e.message);
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
module.exports = { preparar };
