"use strict";
// DDL aditiva e explícita. Nenhuma tabela do ERP é recriada ou alterada.
async function executar() {
  const aplicar = process.argv.includes("--aplicar");
  const ERP = require("../models");
  const m = require("../clinica2/modelos").modelos(ERP.sequelize);
  console.log(
    JSON.stringify(
      {
        modo: aplicar ? "aplicar" : "somente-plano",
        versao: "clinica2-v21",
        tabelas: Object.values(m).map((x) => x.getTableName()),
        destrutivo: false,
      },
      null,
      2,
    ),
  );
  if (aplicar) {
    console.log(
      await require("../../migration/clinica2-v21-001").up(ERP, {
        indexarLegado: process.argv.includes("--indexar"),
      }),
    );
    console.log("Tabelas aditivas preparadas. Nenhuma automação foi ativada.");
  }
  await ERP.sequelize.close();
}
if (require.main === module)
  executar().catch((e) => {
    console.error("Preparação clínica falhou:", e.message);
    process.exitCode = 1;
  });
module.exports = { executar };
