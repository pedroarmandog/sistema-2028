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
function scopesUsuario(u) {
  const p = json(u.permissoes, null);
  return Object.keys(PERMISSOES).filter(
    (s) =>
      (admin(u) &&
        (u.permissoes == null || (Array.isArray(p) && p.length === 0))) ||
      PERMISSOES[s].some((k) => Array.isArray(p) && p.includes(k)),
  );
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
  membros,
  inteiro,
  publico,
  origem,
  igual,
  chaves,
};
