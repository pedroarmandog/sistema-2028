"use strict";
const V = require("./validacao");
function ids(valor) {
  const lista = Array.isArray(valor) ? valor : [valor];
  if (!lista.length || lista.some(v => !["string", "number"].includes(typeof v) || !String(v).trim() || String(v).length > 64))
    throw V.falha("Selecione pelo menos um serviço disponível.");
  const result = lista.map(v => String(v).trim());
  if (new Set(result).size !== result.length) throw V.falha("Não repita o mesmo serviço.");
  return result;
}
function doPedido(p) {
  const itens = V.json(p.servicos, []);
  return Array.isArray(itens) && itens.length ? itens.map(s => s.id) : [p.servico_id];
}
function resumo(itens) {
  const nome = itens.map(s => s.nome).join(" + ");
  return nome.length <= 200 ? nome : itens[0].nome.slice(0, 155) + " + " + (itens.length - 1) + " serviços";
}
module.exports = { ids, doPedido, resumo };
