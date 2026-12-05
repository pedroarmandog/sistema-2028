"use strict";
const crypto = require("node:crypto");
const erro = (m, status = 400) => Object.assign(Error(m), { status });
function chaves(o, keys) {
  if (
    !o ||
    typeof o !== "object" ||
    Array.isArray(o) ||
    Object.keys(o).some((k) => !keys.includes(k))
  )
    throw erro("Parâmetros inválidos.");
}
function inteiro(v, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw erro("Número inválido.");
  return n;
}
function texto(v, max = 200) {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw erro("Texto inválido.");
  return v.trim();
}
function json(v, f = {}) {
  try {
    return typeof v === "string"
      ? JSON.parse(v)
      : v == null
        ? f
        : JSON.parse(JSON.stringify(v));
  } catch {
    return f;
  }
}
function canon(o) {
  if (o instanceof Date) return o.toISOString();
  if (Array.isArray(o)) return o.map(canon);
  if (o && typeof o === "object")
    return Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, canon(o[k])]),
    );
  return o;
}
const hash = (o) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(canon(o)))
    .digest("hex");
const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
const hoje = (d) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d || new Date());
const data = (v) => {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(+new Date(v + "T12:00:00Z")) ||
    new Date(v + "T12:00:00Z").toISOString().slice(0, 10) !== v
  )
    throw erro("Data inválida.");
  return v;
};
const substituir = (s, d) =>
  String(s).replace(/\{([a-z_]+)\}/g, (raw, k) => d[k] ?? raw);
const telefone = (s) => {
  let n = String(s || "").replace(/\D/g, "");
  if (n.length === 10 || n.length === 11) n = "55" + n;
  return /^\d{12,15}$/.test(n) ? n : null;
};
module.exports = {
  erro,
  chaves,
  inteiro,
  texto,
  json,
  hash,
  norm,
  hoje,
  data,
  substituir,
  telefone,
  uuid: () => crypto.randomUUID(),
};
