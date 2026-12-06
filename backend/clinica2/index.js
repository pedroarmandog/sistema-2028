"use strict";
let instancia;
function criar(op) {
  const s = require("./servico").criar(op);
  for (const file of [
    "consultas",
    "cadastros",
    "operacoes",
    "documentos",
    "automacoes",
    "portal",
    "protocolos",
  ])
    require("./" + file).instalar(s);
  return s;
}
function obter() {
  return instancia;
}
const cacheERP = new WeakMap();
async function paraERP(ERP, midias) {
  if (cacheERP.has(ERP)) return cacheERP.get(ERP);
  if (!(await require("./portal").disponivel(ERP))) return null;
  const service = criar({
    ERP,
    midias: midias || require("../services/midias").instancia(),
  });
  cacheERP.set(ERP, service);
  return service;
}
function instalar(app, { ERP, authUser, midias } = {}) {
  require("./hooks").instalar(ERP);
  let router;
  app.use("/api/clinica", async (req, res, next) => {
    try {
      if (!router) {
        const tables = await ERP.sequelize.getQueryInterface().showAllTables();
        if (
          !tables
            .map((x) => (typeof x === "string" ? x : Object.values(x)[0]))
            .includes("clinica2_controle")
        )
          return res.status(503).json({
            erro: "Prepare o módulo com backend/scripts/preparar-clinica2.js antes de ativar.",
          });
        instancia = criar({
          ERP,
          midias: midias || require("../services/midias").instancia(),
        });
        router = require("./rotas").criar(instancia, { authUser });
      }
      return router(req, res, next);
    } catch (e) {
      res.status(503).json({
        erro: "Módulo clínico indisponível. Os outros módulos continuam disponíveis.",
      });
    }
  });
}
async function executarAutomacoes() {
  if (!instancia) {
    const ERP = require("../models");
    const tables = await ERP.sequelize.getQueryInterface().showAllTables();
    if (!tables.includes("clinica2_config")) return;
    instancia = criar({
      ERP,
      midias: require("../services/midias").instancia(),
    });
  }
  return instancia.processarAutomacoes();
}
async function validarEnvio(envio) {
  if (!instancia) {
    const ERP = require("../models");
    instancia = criar({
      ERP,
      midias: require("../services/midias").instancia(),
    });
  }
  return instancia.validarEnvio(envio);
}
module.exports = {
  criar,
  obter,
  instalar,
  executarAutomacoes,
  validarEnvio,
  paraERP,
};
