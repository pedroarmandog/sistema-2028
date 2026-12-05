"use strict";
const V = require("./validacao");
const gerenciado = (e) => {
  const c = V.json(e.contexto);
  return !!(c.relacionamentoCampanha || c.relacionamentoEvento);
};
async function recuperar(ERP, antes) {
  const { Op } = require("sequelize");
  const rows = await ERP.EnvioAgendado.findAll({
    where: { status: "enviando", updatedAt: { [Op.lt]: antes } },
    limit: 500,
  });
  for (const e of rows)
    if (gerenciado(e))
      await e.update({
        status: "erro",
        erroMensagem:
          "Resultado incerto após interrupção. Revise antes de qualquer novo envio; repetição automática bloqueada.",
      });
}
async function processar(s, envio, whatsapp, LogEnvio, validarInjetado) {
  if (
    await require("../services/marketingPolitica").bloquearEnvio(s.ERP, envio)
  )
    return;
  if (!whatsapp.isConectado(String(envio.empresaId))) return;
  const M = s.ERP.EnvioAgendado;
  const [claim] = await M.update(
    { status: "enviando", tentativas: 3 },
    {
      where: {
        id: envio.id,
        empresaId: envio.empresaId,
        status: "pendente",
        tentativas: envio.tentativas,
      },
    },
  );
  if (!claim) return;
  await envio.reload();
  let iniciou = false;
  const valido = () =>
    validarInjetado
      ? validarInjetado(envio)
      : require("./index").validarEnvio(envio);
  try {
    if (!(await valido())) {
      await envio.update({
        status: "cancelado",
        erroMensagem: "Autorização, conteúdo, saldo ou elegibilidade mudou.",
      });
      return;
    }
    await LogEnvio?.create({
      empresaId: envio.empresaId,
      envioAgendadoId: envio.id,
      evento: "envio_iniciado",
      mensagem: "Envio de relacionamento autorizado.",
    }).catch(() => {});
    iniciou = true;
    const r = await whatsapp.enviarMensagem(
      String(envio.empresaId),
      envio.telefoneDestino,
      envio.conteudoFinal,
      envio.imagemPath || null,
      {
        mensagemId:
          "PR" +
          require("node:crypto")
            .createHash("sha256")
            .update(String(envio.empresaId) + ":" + envio.id)
            .digest("hex")
            .slice(0, 24)
            .toUpperCase(),
        autorizar: async () => {
          if (!(await valido())) throw V.erro("Autorização revogada.", 403);
        },
      },
    );
    if (r.sucesso) {
      await envio.update({
        status: "enviado",
        dataEnvio: s.agora(),
        erroMensagem: null,
      });
    } else if (r.incerto) {
      await envio.update({
        status: "erro",
        erroMensagem:
          "Resultado incerto. Reenvio automático bloqueado; revisão necessária.",
      });
    } else if (r.temporario) {
      await envio.update({
        status: "pendente",
        tentativas: Math.min(
          2,
          Math.max(
            0,
            (Number(V.json(envio.contexto).tentativasRelacionamento) || 0) + 1,
          ),
        ),
        contexto: {
          ...V.json(envio.contexto),
          tentativasRelacionamento:
            (Number(V.json(envio.contexto).tentativasRelacionamento) || 0) + 1,
        },
        erroMensagem: r.erro,
      });
      if (V.json(envio.contexto).tentativasRelacionamento >= 3)
        await envio.update({ status: "erro", tentativas: 3 });
    } else
      await envio.update({
        status: r.bloqueado ? "cancelado" : "erro",
        erroMensagem: r.erro || "Envio não autorizado.",
      });
    await LogEnvio?.create({
      empresaId: envio.empresaId,
      envioAgendadoId: envio.id,
      evento: r.sucesso ? "envio_sucesso" : "envio_erro",
      mensagem: envio.erroMensagem || "Mensagem aceita pelo WhatsApp.",
    }).catch(() => {});
  } catch (e) {
    await envio.update({
      status: "erro",
      erroMensagem: iniciou
        ? "Resultado incerto; revisão necessária."
        : e.status
          ? e.message
          : "Validação indisponível. Envio bloqueado.",
    });
  }
  const c = V.json(envio.contexto);
  if (c.contatoId)
    await s.ERP.Contato.update(
      {
        status:
          envio.status === "enviado"
            ? "enviado"
            : envio.status === "erro"
              ? "erro"
              : "pendente",
      },
      {
        where: {
          id: c.contatoId,
          empresaId: envio.empresaId,
          campanhaId: c.campanhaId,
        },
      },
    );
  if (c.relacionamentoCampanha)
    await s.campanhas.finalizar(envio.empresaId, c.relacionamentoCampanha);
}
module.exports = { gerenciado, recuperar, processar };
