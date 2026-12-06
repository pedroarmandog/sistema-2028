"use strict";
const V = require("../services/clientePortal/validacao");
const tipos = [
  "exame",
  "vacina",
  "vermifugo",
  "antiparasitario",
  "retorno",
  "evolucao",
  "peso",
  "documento",
  "retificacao",
  "protocolo",
];
const plain = (v) =>
  typeof v === "string" ? v.replace(/<[^>]*>/g, "").slice(0, 20000) : "";
function objeto(v, profundidade = 0) {
  if (profundidade > 6) throw V.falha("Conteúdo muito aninhado.");
  if (v == null) return null;
  if (typeof v === "string") return V.texto(v, 12000);
  if (typeof v === "boolean") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw V.falha("Número inválido.");
    return v;
  }
  if (Array.isArray(v)) {
    if (v.length > 150) throw V.falha("Limite de itens excedido.");
    return v.map((x) => objeto(x, profundidade + 1));
  }
  if (typeof v === "object") {
    const entries = Object.entries(v);
    if (entries.length > 100) throw V.falha("Limite de campos excedido.");
    const out = {};
    for (const [k, x] of entries) {
      if (
        !/^[a-zA-Z][a-zA-Z0-9_]{0,70}$/.test(k) ||
        ["constructor", "prototype", "__proto__"].includes(k)
      )
        throw V.falha("Campo inválido.");
      out[k] = objeto(x, profundidade + 1);
    }
    return out;
  }
  throw V.falha("Conteúdo inválido.");
}
function pagina(q = {}) {
  return {
    limit: V.inteiro(q.limite || 25, 1, 100),
    offset:
      (V.inteiro(q.pagina || 1, 1, 100000) - 1) *
      V.inteiro(q.limite || 25, 1, 100),
    pagina: V.inteiro(q.pagina || 1, 1, 100000),
  };
}
function chave(v) {
  return V.texto(v, 100, true);
}
module.exports = { ...V, plain, objeto, pagina, chave, tipos };
