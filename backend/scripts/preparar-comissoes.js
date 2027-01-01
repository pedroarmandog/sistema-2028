"use strict";
// Migração aditiva restrita: não altera tabelas existentes nem valores históricos.
async function main() {
  const models = require("../models");
  try {
    await require("../services/comissoes/estrutura").preparar(
      models.RegraComissaoProfissional,
    );
    console.log(
      "Estrutura de vínculos de comissão preparada. Nenhum estoque ou comissão histórica foi alterado.",
    );
  } finally {
    await models.sequelize.close();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { main };
