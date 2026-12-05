"use strict";
async function diagnosticar(ERP) {
  const verificacoes = [];
  try {
    require.resolve("../services/clienteComunicacao");
    verificacoes.push({
      item: "Preferências de comunicação existentes",
      ok: true,
    });
  } catch {
    verificacoes.push({
      item: "Preferências de comunicação existentes",
      ok: false,
      acao: "Falta backend/services/clienteComunicacao.js já referenciado pelo WhatsApp atual. Recupere o arquivo da versão publicada antes de habilitar envios. Não substitua por uma função que autorize todos.",
    });
  }
  const s = require("../relacionamento/servico").criar({ ERP });
  try {
    await s.pronto();
    verificacoes.push({ item: "Migração adicional", ok: true });
  } catch (e) {
    verificacoes.push({
      item: "Migração adicional",
      ok: false,
      acao: e.status ? e.message : "Verifique a conexão do banco.",
    });
  }
  for (const n of [
    "Cliente",
    "Pet",
    "Venda",
    "Produto",
    "Agendamento",
    "Campanha",
    "Contato",
    "EnvioAgendado",
    "MensagemAutomatica",
    "LogEnvio",
  ])
    verificacoes.push({ item: "Modelo existente " + n, ok: !!ERP[n] });
  return {
    pronto: verificacoes.every((v) => v.ok),
    verificacoes,
    observacao:
      "Verificação local de dependências e schema; nenhuma sessão WhatsApp é iniciada e nenhuma mensagem é enviada.",
  };
}
if (require.main === module) {
  require("dotenv").config();
  const ERP = require("../models");
  diagnosticar(ERP)
    .then((r) => {
      console.log(JSON.stringify(r, null, 2));
      if (!r.pronto) process.exitCode = 1;
    })
    .catch(() => {
      console.error(
        "Diagnóstico indisponível; confira o banco e as dependências.",
      );
      process.exitCode = 1;
    })
    .finally(() => ERP.sequelize.close());
}
module.exports = { diagnosticar };
