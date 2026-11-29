"use strict";
require("dotenv").config();
(async () => {
  const ERP = require("../models");
  try {
    await ERP.sequelize.authenticate();
    const m = require("../planosPacotes/modelos");
    if (process.argv.includes("--aplicar")) {
      await m.migrar(ERP.sequelize);
      console.log(
        "Planos e Pacotes: oito tabelas próprias preparadas. Tabelas existentes não foram alteradas.",
      );
    } else {
      const q = ERP.sequelize.getQueryInterface();
      for (const M of Object.values(m.modelos(ERP.sequelize))) {
        try {
          await q.describeTable(M.getTableName());
          console.log(M.getTableName() + ": presente");
        } catch (e) {
          if (/no such table|doesn't exist|unknown table/i.test(e.message))
            console.log(M.getTableName() + ": criar com --aplicar");
          else throw e;
        }
      }
    }
  } finally {
    await ERP.sequelize.close();
  }
})().catch((e) => {
  console.error("Preparação não concluída:", e.name, e.message);
  process.exitCode = 1;
});
