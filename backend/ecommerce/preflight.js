"use strict";
// Leitura da estrutura existente, antes de criar qualquer tabela do canal online.
async function verificar(db) {
  for (const dependency of ["@aws-sdk/client-s3", "sharp"]) {
    try {
      require.resolve(dependency);
    } catch {
      throw Error(
        "Dependência do armazenamento existente ausente: " +
          dependency +
          ". Preserve seu package.json atual e instale a biblioteca antes de continuar.",
      );
    }
  }
  const q = db.getQueryInterface();
  for (const [table, fields] of [
    ["itens", ["estoqueAtual", "estoqueMinimo", "estoqueIdeal"]],
    ["historico_estoque", ["estoque_anterior", "quantidade", "novo_estoque"]],
  ]) {
    const schema = await q.describeTable(table);
    for (const field of fields) {
      if (
        !/^DECIMAL\(15,\s*3\)$/i.test(
          Object.entries(schema).find(
            ([key]) => key.toLowerCase() === field.toLowerCase(),
          )?.[1]?.type || "",
        )
      )
        throw Error(
          "Pré-requisito: " +
            table +
            "." +
            field +
            " precisa ser DECIMAL(15,3). Revise a migração preparar-granel.js antes de habilitar vendas fracionadas. Nenhum saldo foi alterado.",
        );
    }
  }
  for (const [table, fields] of [
    ["itens", ["empresa_id", "unidade", "preco"]],
    [
      "vendas",
      [
        "empresa_id",
        "estoqueProcessado",
        "status_fiscal",
        "modo_emissao",
        "indicador_presenca",
      ],
    ],
    ["contas_receber", ["empresa_id", "valor", "valorPago", "documentoOrigem"]],
  ]) {
    const schema = await q.describeTable(table);
    for (const field of fields)
      if (
        !Object.keys(schema).some(
          (key) => key.toLowerCase() === field.toLowerCase(),
        )
      )
        throw Error(
          "Estrutura do ERP incompleta: " +
            table +
            "." +
            field +
            ". Atualize a base correspondente antes desta migração.",
        );
  }
  return { ok: true };
}
module.exports = { verificar };
