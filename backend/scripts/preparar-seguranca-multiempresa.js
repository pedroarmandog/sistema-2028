"use strict";
// Diagnóstico por padrão. Aplicação exige --aplicar e backup prévio pelo operador.
require("dotenv").config();
(async () => {
  const ERP = require("../models");
  try {
    await ERP.sequelize.authenticate();
    let mapa = [];
    const pos = process.argv.indexOf("--mapa");
    if (pos >= 0) {
      const path = process.argv[pos + 1];
      if (!path) throw Error("Informe o JSON do mapa.");
      mapa = JSON.parse(require("node:fs").readFileSync(path, "utf8"));
      if (!Array.isArray(mapa)) throw Error("Mapa deve ser uma lista.");
    }
    const r = await require("../services/multiempresa/migracao").executar(ERP, {
      aplicar: process.argv.includes("--aplicar"),
      mapa,
    });
    console.log(JSON.stringify(r, null, 2));
  } finally {
    await ERP.sequelize.close();
  }
})().catch((e) => {
  console.error("Preparação multiempresa não concluída:", e.name, e.message);
  process.exitCode = 1;
});
