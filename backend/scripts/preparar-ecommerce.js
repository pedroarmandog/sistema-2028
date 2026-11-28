"use strict";
// Migração aditiva explícita. Não inicia WhatsApp, workers, cron ou o servidor.
require("dotenv").config();
(async () => {
  const { sequelize } = require("../models/Cliente");
  try {
    await sequelize.authenticate();
    await require("../ecommerce/preflight").verificar(sequelize);
    const m = await require("../ecommerce/modelos").migrar(sequelize);
    console.log(
      "E-commerce: " +
        Object.keys(m).length +
        " tabelas preparadas. Nenhuma tabela do ERP foi alterada.",
    );
  } finally {
    await sequelize.close();
  }
})().catch((e) => {
  console.error("Migração do E-commerce falhou:", e.name, e.message);
  process.exitCode = 1;
});
