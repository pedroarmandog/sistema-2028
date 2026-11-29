"use strict";
// Default preserva a validação explícita. --preparar-base audita e faz backup
// verificado antes de ampliar a estrutura que o canal online necessita.
async function executar(db, { prepararBase = false, backupDir } = {}) {
  const preflight = require("../ecommerce/preflight");
  // Dependências são verificadas antes de qualquer alteração no banco.
  for (const d of ["@aws-sdk/client-s3", "sharp"]) require.resolve(d);
  let backup;
  if (prepararBase) {
    const base = require("../ecommerce/preparacaoBase"),
      plano = await base.planejar(db);
    console.log(
      "Preparação necessária:",
      JSON.stringify({
        estoque: plano.alteracoes.map(({ acao, table, col, atual, alvo }) => ({
          acao,
          tabela: table,
          coluna: col,
          atual,
          destino: alvo ? `DECIMAL(${alvo.precisao},${alvo.escala})` : null,
        })),
        campos: plano.adicoes.map(({ table, col }) => ({
          tabela: table,
          coluna: col,
        })),
      }),
    );
    if (plano.alteracoes.length || plano.adicoes.length) {
      backup =
        await require("../services/backupPreparacaoEcommerce").criarPadrao(
          db,
          plano.tabelas,
          backupDir,
        );
      console.log("Backup conferido:", backup.arquivo);
      console.log("Manifesto:", backup.manifesto);
      // Revalidar logo antes do DDL; uma falha no backup ou auditoria impede aplicar.
      await base.aplicar(db, await base.planejar(db));
    }
  }
  await preflight.verificar(db);
  const m = await require("../ecommerce/modelos").migrar(db);
  console.log(
    "E-commerce: " +
      Object.keys(m).length +
      " tabelas preparadas. Nenhum saldo foi recalculado.",
  );
  return { ok: true, backup, tabelas: Object.keys(m).length };
}
module.exports = { executar };
if (require.main === module) {
  require("dotenv").config();
  (async () => {
    const { sequelize } = require("../models/Cliente");
    try {
      await sequelize.authenticate();
      await executar(sequelize, {
        prepararBase: process.argv.includes("--preparar-base"),
      });
    } finally {
      await sequelize.close();
    }
  })().catch((e) => {
    console.error("Migração do E-commerce falhou:", e.name, e.message);
    process.exitCode = 1;
  });
}
