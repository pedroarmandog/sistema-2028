"use strict";
// Somente leitura por padrão. Nunca executar sem um escopo explícito.
require("dotenv").config();
const fs = require("node:fs/promises");
const args = Object.fromEntries(
  process.argv.slice(2).map((s) => {
    const i = s.indexOf("=");
    return i < 0
      ? [s.replace(/^--/, ""), true]
      : [s.slice(2, i), s.slice(i + 1)];
  }),
);
async function main() {
  if (!args.empresa && !args.todas)
    throw Error("Informe --empresa=ID ou --todas (somente auditoria).");
  const m = require("../models"),
    s = require("../services/integridade/recuperacao").criar(m),
    db = m.Produto.sequelize;
  try {
    if (args.aplicar) {
      if (
        args.todas ||
        args.confirmar !== "APLICAR" ||
        !args.plano ||
        !args.empresa
      )
        throw Error(
          "Aplicação exige --empresa=ID --plano=arquivo.json --confirmar=APLICAR.",
        );
      const plano = JSON.parse(await fs.readFile(args.plano, "utf8"));
      console.log(
        JSON.stringify(await s.aplicar(Number(args.empresa), plano), null, 2),
      );
      return;
    }
    const empresas = args.todas
      ? await db.query(
          "SELECT DISTINCT empresa_id FROM itens WHERE empresa_id IS NOT NULL",
          { type: require("sequelize").QueryTypes.SELECT },
        )
      : [{ empresa_id: Number(args.empresa) }];
    const resultado = [];
    for (const e of empresas) {
      const estoque = await s.auditar(e.empresa_id);
      const comissao = await require("../services/comissoes")
        .criar(m)
        .relatorio(e.empresa_id, {
          dataInicio: args.inicio,
          dataFim: args.fim,
        });
      resultado.push({
        estoque,
        comissoes: {
          pendencias: comissao.pendencias,
          totaisConfirmados: comissao.totais,
        },
      });
    }
    const conteudo = JSON.stringify(
      { somenteLeitura: true, empresas: resultado },
      null,
      2,
    );
    if (args.saida) await fs.writeFile(args.saida, conteudo);
    else console.log(conteudo);
  } finally {
    await db.close();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
