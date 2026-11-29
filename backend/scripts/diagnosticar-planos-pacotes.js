"use strict";
// Diagnóstico somente leitura: SELECT LIMIT 0, sem retornar dados das empresas.
require("dotenv").config();
(async () => {
  const ERP = require("../models");
  try {
    await ERP.sequelize.authenticate();
    const m = require("../planosPacotes/modelos").modelos(ERP.sequelize),
      resultados = [];
    async function verificar(nome, M, attributes) {
      try {
        await M.findAll({
          limit: 0,
          logging: false,
          ...(attributes ? { attributes } : {}),
        });
        resultados.push({ etapa: nome, status: "OK" });
      } catch (e) {
        resultados.push({
          etapa: nome,
          status: "ERRO",
          codigo: e.original?.code || e.name,
          mensagem: e.original?.sqlMessage || e.message,
        });
      }
    }
    await verificar("Empresa (trava da operação)", ERP.Empresa);
    await verificar("Produto (campos necessários ao plano)", ERP.Produto, [
      "id",
      "nome",
      "tipo",
      "preco",
    ]);
    await verificar("Produto (cadastro completo legado)", ERP.Produto);
    for (const [n, M] of Object.entries(m)) await verificar(n, M);
    console.log("DIAGNOSTICO_PLANOS:", JSON.stringify(resultados, null, 2));
    if (
      resultados.some(
        (r) =>
          r.status === "ERRO" &&
          r.etapa !== "Produto (cadastro completo legado)",
      )
    )
      process.exitCode = 1;
  } finally {
    await ERP.sequelize.close();
  }
})().catch((e) => {
  console.error(
    "DIAGNOSTICO_PLANOS_FALHOU:",
    e.original?.code || e.name,
    e.original?.sqlMessage || e.message,
  );
  process.exitCode = 1;
});
