"use strict";
const { preparar } = require("../relacionamento/modelos");
if (require.main === module) {
  require("dotenv").config();
  const { sequelize } = require("../models/Cliente");
  preparar(sequelize)
    .then((t) =>
      console.log(
        "Relacionamento preparado: " +
          t.length +
          " tabelas adicionais. Nenhum saldo, sessão ou campanha existente foi alterado. Novas capacidades permanecem desativadas.",
      ),
    )
    .catch((e) => {
      console.error("Preparação não concluída:", e.message);
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
module.exports = { preparar };
