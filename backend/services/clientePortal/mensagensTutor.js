"use strict";
const V = require("./validacao");
function resposta(p, pet, acao) {
  const proposta = V.json(p.proposta);
  const d = ["propor", "aceitar_proposta"].includes(acao) ? proposta.data : p.data;
  const h = ["propor", "aceitar_proposta"].includes(acao) ? proposta.hora : p.hora;
  const quando = String(d || "").split("-").reverse().join("/") + " às " + String(h || "");
  if (["aceitar", "aceitar_proposta"].includes(acao)) return { titulo: "Agendamento confirmado!", texto: "O agendamento de " + pet + " foi confirmado para " + quando + ". Estamos esperando vocês! 🐾" };
  if (acao === "propor") return { titulo: "Novo horário disponível!", texto: "Temos uma nova sugestão de horário para " + pet + ": " + quando + ". Acesse o aplicativo para responder." };
  if (acao === "recusar") return { titulo: "Solicitação recusada", texto: "Não foi possível confirmar o horário solicitado para " + pet + ". Acesse o aplicativo para mais informações." };
  return null;
}
module.exports = { resposta };
