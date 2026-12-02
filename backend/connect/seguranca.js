"use strict";
const crypto = require("node:crypto");
const erro = (mensagem, status = 400, code = "INVALID_REQUEST") =>
  Object.assign(Error(mensagem), { status, code });
const hash = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const segredo = () => crypto.randomBytes(32).toString("base64url");
function json(v, fallback = []) {
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return fallback;
    }
  }
  return v ?? fallback;
}
const PAPEL = new Set([
  "admin",
  "administrador",
  "administradores",
  "acessototal",
  "master",
]);
const admin = (u) =>
  PAPEL.has(
    String(u?.grupoUsuario || "")
      .normalize("NFD")
      .replace(/[^a-zA-Z]/g, "")
      .toLowerCase(),
  );
const PERMISSOES = {
  clientes: ["cliente", "cliente.meus-clientes", "clientes:ver"],
  pets: ["pet", "pet.meus-pets"],
  planos: ["atendimento.planos", "atendimento.contratos"],
  agenda: ["atendimento.agenda"],
  estoque: ["item", "item.meus-itens", "produtos:ver"],
  vendas: ["atendimento.vendas", "vendas:ver"],
  financeiro: ["financeiro", "financeiro.relatorios"],
  marketing: ["marketing"],
  compras: ["compras", "compras.entrada"],
  fornecedores: ["compras", "compras.fornecedores"],
  caixa: ["atendimento.caixa", "caixa:ver"],
  orcamentos: ["atendimento.orcamento"],
  fiscal: ["fiscal:consultar", "fiscal:central_fiscal"],
  ecommerce: ["ecommerce:ver", "ecommerce"],
};
// Capacidade operacional não é uma matriz de leitura de módulos.
const FLAGS_LEGADAS = new Set([
  "operador_caixa",
  "abrir_gaveta",
  "gerente",
  "alterar_credito",
  "excluir_item",
  "visualizar_atendimentos",
  "ajustar_estoque",
  "restricao_ip",
]);
function perfilUsuario(u) {
  let p = u.permissoes;
  for (let i = 0; i < 3 && typeof p === "string"; i++) {
    try {
      p = JSON.parse(p);
    } catch {
      return {
        valido: false,
        legado: false,
        base: [],
        maximos: [],
        formato: "invalido",
      };
    }
  }
  const todos = Object.keys(PERMISSOES),
    nulo = p == null;
  const array = Array.isArray(p) && p.every((x) => typeof x === "string");
  const mapa =
    p &&
    typeof p === "object" &&
    !Array.isArray(p) &&
    Object.values(p).every((x) => typeof x === "boolean");
  if (!nulo && !array && !mapa)
    return {
      valido: false,
      legado: false,
      base: [],
      maximos: [],
      formato: "invalido",
    };
  const keys = array
    ? p
    : mapa
      ? Object.keys(p).filter((k) => p[k] === true)
      : [];
  const vazio = nulo || (array && keys.length === 0);
  const operacional =
    array && keys.length > 0 && keys.every((k) => FLAGS_LEGADAS.has(k));
  const base =
    admin(u) && (vazio || operacional)
      ? todos
      : todos.filter((s) => PERMISSOES[s].some((k) => keys.includes(k)));
  // O ERP mantém acesso legado quando não há matriz; o Connect exige uma
  // concessão administrativa individual antes de expor dados de usuário comum.
  const maximos = vazio ? todos : base;
  return {
    valido: true,
    legado: vazio,
    base,
    maximos,
    formato: nulo ? "nulo" : array ? "lista" : "mapa",
  };
}
function scopesUsuario(u) {
  return perfilUsuario(u).base;
}
const membros = require("../services/multiempresa/usuarios").membros;
function inteiro(v, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw erro("Número inválido.");
  return n;
}
function publico(v) {
  let u;
  try {
    u = new URL(v);
  } catch {
    throw erro("URL HTTPS inválida.");
  }
  const h = u.hostname.toLowerCase();
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.hash ||
    (u.port && u.port !== "443") ||
    h.includes("*") ||
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    !h.includes(".") ||
    /^[\d.]+$/.test(h) ||
    h.includes(":")
  )
    throw erro("Use uma URL pública HTTPS sem fragmentos.");
  return u;
}
function origem(v) {
  const u = publico(v);
  if (u.pathname !== "/" || u.search)
    throw erro("CONNECT_ORIGIN deve conter somente a origem HTTPS.");
  return u.origin;
}
function igual(a, b) {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function chaves(obj, permitidas) {
  if (
    !obj ||
    typeof obj !== "object" ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !permitidas.includes(k))
  )
    throw erro("Parâmetros não permitidos.");
}
module.exports = {
  erro,
  hash,
  segredo,
  json,
  admin,
  scopesUsuario,
  perfilUsuario,
  membros,
  inteiro,
  publico,
  origem,
  igual,
  chaves,
};
