"use strict";
// Migração existente, agora com planejamento completo antes de qualquer DDL.
const { DataTypes } = require("sequelize"),
  P = require("../services/precisaoEstoque");
const quantidades = [
  ["itens", ["estoqueAtual", "estoqueMinimo", "estoqueIdeal"]],
  ["historico_estoque", ["estoque_anterior", "quantidade", "novo_estoque"]],
];
const marcadores = ["vendas", "entradas_mercadoria", "saidas_mercadoria"];
const coluna = (schema, nome) =>
  Object.keys(schema).find((k) => k.toLowerCase() === nome.toLowerCase());
const quote = (s) => "`" + String(s).replace(/`/g, "``") + "`";
async function planejar(db) {
  const q = db.getQueryInterface(),
    alteracoes = [];
  for (const [table, cols] of quantidades) {
    const schema = await q.describeTable(table);
    for (const esperado of cols) {
      const col = coluna(schema, esperado);
      if (!col) throw Error("Coluna ausente: " + table + "." + esperado);
      const atual = schema[col];
      if (P.compativel(atual.type)) continue;
      const alvo = P.destino(atual.type),
        max = "9".repeat(alvo.inteiros) + "." + "9".repeat(alvo.escala);
      const [[r]] = await db.query(
        "SELECT COUNT(*) AS invalidos FROM " +
          quote(table) +
          " WHERE " +
          quote(col) +
          " > " +
          max +
          " OR " +
          quote(col) +
          " < -" +
          max +
          " OR " +
          quote(col) +
          " <> ROUND(" +
          quote(col) +
          ", " +
          alvo.escala +
          ")",
        { logging: false },
      );
      if (Number(r.invalidos))
        throw Error(
          "Valores fora da faixa ou precisão suportada em " +
            table +
            "." +
            col +
            ". Conversão cancelada para não arredondar/truncar saldos.",
        );
      alteracoes.push({
        acao: "decimal",
        table,
        col,
        atual: atual.type,
        alvo,
        definicao: {
          allowNull: atual.allowNull ?? true,
          ...(atual.defaultValue != null
            ? { defaultValue: atual.defaultValue }
            : {}),
          ...(atual.comment ? { comment: atual.comment } : {}),
        },
      });
    }
  }
  for (const table of marcadores) {
    const schema = await q.describeTable(table);
    if (!coluna(schema, "estoqueProcessado"))
      alteracoes.push({ acao: "marcador", table, col: "estoqueProcessado" });
  }
  return {
    alteracoes,
    tabelas: [...quantidades.map((x) => x[0]), ...marcadores],
  };
}
async function preparar(db, { plano } = {}) {
  const q = db.getQueryInterface();
  plano ||= await planejar(db);
  for (const a of plano.alteracoes) {
    if (a.acao === "decimal") {
      let type = DataTypes.DECIMAL(a.alvo.precisao, a.alvo.escala);
      if (a.alvo.unsigned) type = type.UNSIGNED;
      await q.changeColumn(a.table, a.col, { ...a.definicao, type });
      console.log(
        "Precisão preservada: " +
          a.table +
          "." +
          a.col +
          " → " +
          type.toString(),
      );
    } else {
      await q.addColumn(a.table, a.col, {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
      console.log("Controle transacional: " + a.table + "." + a.col);
    }
  }
  console.log(
    "Preparação granel concluída. Registros anteriores não foram remarcados nem tiveram saldo recalculado.",
  );
  return plano;
}
module.exports = { preparar, planejar, coluna };
if (require.main === module) {
  require("dotenv").config({
    path: require("node:path").resolve(__dirname, "../../.env"),
  });
  const { sequelize } = require("../models/Cliente");
  (async () => {
    const plano = await planejar(sequelize);
    if (plano.alteracoes.length) {
      const backup =
        await require("../services/backupPreparacaoEcommerce").criarPadrao(
          sequelize,
          plano.tabelas,
        );
      console.log("Backup conferido:", backup.arquivo);
    }
    await preparar(sequelize, { plano: await planejar(sequelize) });
  })()
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
