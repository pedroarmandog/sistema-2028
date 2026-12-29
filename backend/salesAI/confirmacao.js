"use strict";
const identidade = require("./identidade");
// Resolver a chamada de envio não equivale a receber ACK do servidor.
function validarRetorno(r, id, destino) {
  const remoto = identidade.jid(r?.key?.remoteJid);
  if (
    !r?.key ||
    r.key.id !== id ||
    r.key.fromMe !== true ||
    !remoto ||
    !r.message ||
    !Object.keys(r.message).length ||
    (remoto !== identidade.jid(destino) && r.destinoSolicitado !== destino)
  ) {
    throw Object.assign(
      Error("WhatsApp não retornou uma mensagem válida para este envio."),
      {
        salesCode: "RETORNO_ENVIO_INVALIDO",
        status: 502,
      },
    );
  }
  return r;
}
function codigoSeguro(valor) {
  return String(valor || "ENVIO_SEM_CONFIRMACAO")
    .replace(/[^A-Z0-9_-]/gi, "")
    .slice(0, 60);
}
function confirmado(x) {
  return (
    ["entregue", "lido"].includes(x.estado) ||
    (x.estado === "enviado" && Number(x.dados?.whatsappStatus) >= 2)
  );
}
function aguardando(x) {
  return (
    ["reservado", "aguardando_confirmacao", "incerto"].includes(x.estado) ||
    (x.estado === "enviado" && !confirmado(x))
  );
}
function estadoPublico(x) {
  if (
    x.direcao === "saida" &&
    x.dados?.jobId &&
    x.estado === "enviado" &&
    !confirmado(x)
  )
    return "sem_confirmacao_antigo";
  return x.estado;
}
module.exports = {
  validarRetorno,
  codigoSeguro,
  confirmado,
  aguardando,
  estadoPublico,
};
