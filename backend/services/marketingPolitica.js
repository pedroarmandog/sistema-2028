"use strict";
// Suspensão reversível: conservar modelos e histórico, bloquear novos envios e pendências.
const suprimida = (tipo) => tipo === "atendimento_finalizado";
async function bloquearEnvio(ERP, envio) {
  if (!ERP.MensagemAutomatica) return false;
  const tpl = await ERP.MensagemAutomatica.findOne({
    where: { id: envio.mensagemAutomaticaId, empresaId: envio.empresaId },
    attributes: ["tipo"],
  });
  if (!suprimida(tpl?.tipo)) return false;
  await envio.update({
    status: "cancelado",
    erroMensagem: "Automação Atendimento finalizado suspensa.",
  });
  return true;
}
async function cancelarPendentes(ERP, empresa) {
  const { Op } = require("sequelize");
  const templates = await ERP.MensagemAutomatica.findAll({
    where: {
      tipo: "atendimento_finalizado",
      ...(empresa ? { empresaId: empresa } : {}),
    },
    attributes: ["id", "empresaId"],
  });
  for (const tpl of templates)
    await ERP.EnvioAgendado.update(
      {
        status: "cancelado",
        erroMensagem: "Automação Atendimento finalizado suspensa.",
      },
      {
        where: {
          empresaId: tpl.empresaId,
          mensagemAutomaticaId: tpl.id,
          status: "pendente",
        },
      },
    );
}
module.exports = { suprimida, bloquearEnvio, cancelarPendentes };
