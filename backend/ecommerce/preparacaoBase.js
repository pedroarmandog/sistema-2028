"use strict";
const { DataTypes: D } = require("sequelize"),
  granel = require("../scripts/preparar-granel");
async function planejar(db) {
  const p = await granel.planejar(db),
    q = db.getQueryInterface();
  // Campos já utilizados pelo checkout. Acrescentar somente ausentes e com NULL
  // no histórico: não altera status financeiro nem dispara emissão de nota.
  const fiscal = {
    status_fiscal: {
      type: D.ENUM(
        "pendente",
        "emitida",
        "cancelada",
        "erro",
        "aguardando_correcao",
        "nao_aplicavel",
      ),
      allowNull: true,
      defaultValue: null,
    },
    modo_emissao: {
      type: D.ENUM("automatico", "manual", "lote", "confirmacao"),
      allowNull: true,
      defaultValue: null,
    },
    indicador_presenca: {
      type: D.INTEGER,
      allowNull: true,
      defaultValue: null,
    },
  };
  const vendas = await q.describeTable("vendas"),
    adicoes = [];
  for (const [col, definicao] of Object.entries(fiscal))
    if (!granel.coluna(vendas, col))
      adicoes.push({ table: "vendas", col, definicao });
  for (const [table, cols] of [
    ["itens", ["empresa_id", "unidade", "preco"]],
    ["vendas", ["empresa_id"]],
    ["contas_receber", ["empresa_id", "valor", "valorPago", "documentoOrigem"]],
  ]) {
    const schema = await q.describeTable(table);
    for (const col of cols)
      if (!granel.coluna(schema, col))
        throw Error(
          "Estrutura de origem incompleta: " +
            table +
            "." +
            col +
            ". Nenhuma alteração foi iniciada.",
        );
  }
  return { ...p, adicoes };
}
async function aplicar(db, plano) {
  await granel.preparar(db, { plano });
  for (const a of plano.adicoes) {
    await db.getQueryInterface().addColumn(a.table, a.col, a.definicao);
    console.log("Campo ausente preparado: " + a.table + "." + a.col);
  }
}
module.exports = { planejar, aplicar };
