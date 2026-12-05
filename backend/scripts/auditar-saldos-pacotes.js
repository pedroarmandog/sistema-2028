"use strict";
// Apenas SELECT: identifica divergências; nunca atribui novos saldos a contratos antigos.
const { Op } = require("sequelize");
const V = require("../planosPacotes/validacao");
async function auditar(ERP, empresa) {
  const empresaId = V.inteiro(empresa),
    m = require("../planosPacotes/modelos").modelos(ERP.sequelize);
  const alertas = [];
  let cursor = "",
    analisados = 0;
  for (;;) {
    const contratos = await m.Contrato.findAll({
      where: {
        empresa_id: empresaId,
        ...(cursor ? { id: { [Op.gt]: cursor } } : {}),
      },
      order: [["id", "ASC"]],
      limit: 100,
      raw: true,
    });
    if (!contratos.length) break;
    const ids = contratos.map((c) => c.id),
      where = { empresa_id: empresaId, contrato_id: { [Op.in]: ids } };
    const [consumos, vinculos] = await Promise.all([
      m.Consumo.findAll({ where, raw: true }),
      m.Vinculo.findAll({ where, raw: true }),
    ]);
    for (const c of contratos) {
      const dados = V.json(c.dados),
        motivos = [];
      for (const item of dados.itens || []) {
        const utilizado = consumos
          .filter(
            (x) =>
              x.contrato_id === c.id &&
              x.servico_id === item.servicoId &&
              !x.estornado,
          )
          .reduce((n, x) => n + Number(x.quantidade), 0);
        if (utilizado !== Number(item.consumida || 0))
          motivos.push({
            codigo: "CONSUMO_DIVERGENTE",
            servico: item.servicoId,
            snapshot: Number(item.consumida || 0),
            historico: utilizado,
          });
        if (
          Number(item.consumida || 0) > Number(item.quantidade) ||
          Number(item.quantidade) < 1
        )
          motivos.push({ codigo: "SALDO_INVALIDO", servico: item.servicoId });
        if (
          Number(item.quantidade) === 1 &&
          ["semanal", "diario", "quinzenal"].includes(dados.frequencia) &&
          V.somar(c.inicio, 14) <= c.fim
        )
          motivos.push({
            codigo: "REVISAR_QUANTIDADE_UNICA",
            servico: item.servicoId,
            observacao:
              "Pode ser legítimo. Compare com a contratação; não aumentar automaticamente.",
          });
      }
      const agenda = vinculos.filter((x) => x.contrato_id === c.id);
      if (
        dados.recorrencia?.tipo &&
        dados.recorrencia.tipo !== "nenhuma" &&
        !agenda.length
      )
        motivos.push({ codigo: "RECORRENCIA_SEM_VINCULOS" });
      if (motivos.length)
        alertas.push({
          contrato: c.id,
          plano: c.plano_id,
          inicio: c.inicio,
          fim: c.fim,
          estado: c.estado,
          motivos,
        });
      analisados++;
    }
    cursor = contratos.at(-1).id;
  }
  return { empresa: empresaId, analisados, alertas, somenteLeitura: true };
}
if (require.main === module) {
  require("dotenv").config();
  if (!/^\d+$/.test(process.argv[2] || "")) {
    console.error(
      "Uso: node backend/scripts/auditar-saldos-pacotes.js ID_DA_EMPRESA (somente leitura)",
    );
    process.exitCode = 1;
  } else {
    const ERP = require("../models");
    auditar(ERP, process.argv[2])
      .then((r) => console.log(JSON.stringify(r, null, 2)))
      .catch((e) => {
        console.error("Não foi possível auditar os pacotes:", e.name);
        process.exitCode = 1;
      })
      .finally(() => ERP.sequelize.close());
  }
}
module.exports = { auditar };
