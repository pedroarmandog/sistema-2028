"use strict";
const V = require("./validacao");
const ausente = (e) =>
  e.original?.code === "ER_NO_SUCH_TABLE" ||
  /no such table|doesn't exist/i.test(e.original?.message || e.message);
async function proteger(ERP, ctx, ag, registros, transaction) {
  let ctl, m;
  try {
    m = require("./modelos").modelos(ERP.sequelize);
    ctl = await m.Controle.findOne({
      where: { empresa_id: ctx.empresaId, agendamento_id: ag.id },
      transaction,
    });
  } catch (e) {
    if (ausente(e)) return registros;
    throw e;
  }
  if (!ctl) return registros;
  await require("./seguranca").criar(ERP, m).veterinario(ctx, transaction);
  if (["finalizado", "historico"].includes(ctl.estado))
    throw V.falha(
      "Atendimento clínico finalizado. Utilize a retificação no prontuário para preservar o original.",
      409,
    );
  if (!Array.isArray(registros)) throw V.falha("Prontuário inválido.");
  const protectedRows = V.json(ag.prontuario, []).filter(
    (x) => x.tipo === "clinica2" || x.origem === "clinica2",
  );
  const ids = new Set(protectedRows.map((x) => x.id));
  return [
    ...registros.filter(
      (x) => !ids.has(x.id) && x.tipo !== "clinica2" && x.origem !== "clinica2",
    ),
    ...protectedRows,
  ];
}
module.exports = { proteger };

async function filtrar(ERP, ctx, ag) {
  const rows = V.json(ag.prontuario, []);
  if (!rows.length) return rows;
  const m = require("./modelos").modelos(ERP.sequelize);
  let ctl;
  try {
    ctl = await m.Controle.findOne({
      where: { empresa_id: ctx.empresaId, agendamento_id: ag.id },
    });
  } catch (e) {
    if (ausente(e)) return rows;
    throw e;
  }
  if (!ctl) return rows;
  try {
    await require("./seguranca").criar(ERP, m).permitir(ctx);
    return rows;
  } catch (e) {
    if (e.status !== 403) throw e;
    return rows.filter((x) => x.tipo === "banho" || x.tipo === "compartilhar");
  }
}
async function permitirExportacao(ERP, ctx, ag) {
  const m = require("./modelos").modelos(ERP.sequelize);
  let ctl;
  try {
    ctl = await m.Controle.findOne({
      where: { empresa_id: ctx.empresaId, agendamento_id: ag.id },
    });
  } catch (e) {
    if (ausente(e)) return;
    throw e;
  }
  if (ctl)
    await require("./seguranca").criar(ERP, m).permitir(ctx, "documentos");
}
module.exports.filtrar = filtrar;
module.exports.permitirExportacao = permitirExportacao;
