"use strict";
require("dotenv").config({
  path: require("node:path").resolve(__dirname, "../../.env"),
});
const ERP = require("../models");
require("../services/acessoEmpresa/modelo")
  .preparar(ERP.sequelize)
  .then(() =>
    console.log(
      "Tabela de vínculos administrativos preparada. Nenhuma empresa ou saldo foi alterado.",
    ),
  )
  .catch(() => {
    console.error(
      "Falha ao preparar vínculos. Confira a conexão e a permissão de criar tabela.",
    );
    process.exitCode = 1;
  })
  .finally(() => ERP.sequelize.close());
