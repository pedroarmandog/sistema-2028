"use strict";
// Criação incremental de uma tabela, sem modificar entradas/estoque/financeiro.
require("dotenv").config({
  path: require("node:path").resolve(__dirname, "../../.env"),
});
const ERP = require("../models");
require("../services/entradaFiscal")
  .criar(ERP)
  .preparar()
  .then(() => console.log("Tabela de XMLs originais das entradas preparada."))
  .catch(() => {
    console.error(
      "Não foi possível preparar a tabela de documentos fiscais. Confira o banco e as permissões do usuário SQL.",
    );
    process.exitCode = 1;
  })
  .finally(() => ERP.sequelize.close());
