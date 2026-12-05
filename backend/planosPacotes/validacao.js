"use strict";
const falha = (s, status = 400) =>
  Object.assign(Error(s), { status, publica: true });
const json = (v, f = {}) => {
  try {
    return typeof v === "string" ? JSON.parse(v) : (v ?? f);
  } catch {
    return f;
  }
};
const texto = (v, n = 200) =>
  String(v ?? "")
    .trim()
    .slice(0, n);
const inteiro = (v, min = 1, max = 2147483647) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw falha("Quantidade fora dos limites.");
  return n;
};
const moeda = (v) => {
  if (v == null || (typeof v === "string" && !v.trim()))
    throw falha("Informe o valor monetário.");
  if (typeof v === "string")
    v = v
      .trim()
      .replace(/R\$|\s/g, "")
      .replace(/\.(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 9999999)
    throw falha("Valor monetário inválido.");
  return Math.round((n + Number.EPSILON) * 100) / 100;
};
function dia(v) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v || "") ||
    !Number.isFinite(Date.parse(v + "T12:00:00Z")) ||
    new Date(v + "T12:00:00Z").toISOString().slice(0, 10) !== v
  )
    throw falha("Data inválida.");
  return v;
}
const hoje = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
const somar = (d, n) => {
  const x = new Date(dia(d) + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const hora = (h) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h || ""))
    throw falha("Horário inválido.");
  return h;
};
const {
  recorrencia,
} = require("../../frontend/components/planos-pacotes/recorrencia");
function campos(b = {}) {
  const out = {};
  for (const k of [
    "pelagem",
    "nos",
    "parasitas",
    "comportamento",
    "ocorrencias",
    "observacoesTutor",
    "cuidados",
    "pertences",
    "observacoes",
    "recomendacoes",
  ])
    if (b[k] != null) out[k] = texto(b[k], 4000);
  if (b.checklist != null) {
    if (!Array.isArray(b.checklist) || b.checklist.length > 50)
      throw falha("Checklist inválido.");
    out.checklist = b.checklist.map((x) => texto(x, 180)).filter(Boolean);
  }
  if (b.fotos != null) {
    if (!Array.isArray(b.fotos) || b.fotos.length > 4)
      throw falha("Máximo de quatro fotos por etapa.");
    out.fotos = b.fotos.map((x) => texto(x, 500));
  }
  return out;
}
module.exports = {
  falha,
  json,
  texto,
  inteiro,
  moeda,
  dia,
  hoje,
  somar,
  hora,
  recorrencia,
  campos,
};
