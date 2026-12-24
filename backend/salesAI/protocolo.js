"use strict";
// Resolvedor exclusivo comercial: não importa caches/serviços de empresas.
const valida = (v) =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((n) => Number.isSafeInteger(n) && n >= 0) &&
  v[0] === 2 &&
  v[1] > 0 &&
  v[2] > 0;
function revisao(texto) {
  if (typeof texto !== "string" || texto.length > 4 * 1048576) return null;
  const limpo = texto.replace(/\\+"/g, '"').replace(/&quot;/g, '"');
  const m = limpo.match(/["']client_revision["']\s*:\s*["']?(\d{6,12})(?!\d)/);
  return m ? [2, 3000, Number(m[1])] : null;
}
async function limitada(fn, ms = 3500) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => fn(controller.signal)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Error("Prazo da consulta comercial excedido."));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function resolver(
  lib,
  {
    fetchImpl = typeof fetch === "function" ? fetch : null,
    prazoMs = 3500,
  } = {},
) {
  if (fetchImpl) {
    try {
      const v = await limitada(async (signal) => {
        const r = await fetchImpl("https://web.whatsapp.com/sw.js", {
          signal,
          redirect: "error",
          headers: { "user-agent": "Mozilla/5.0", "cache-control": "no-cache" },
        });
        if (
          !r.ok ||
          Number(r.headers?.get("content-length") || 0) > 4 * 1048576
        )
          return null;
        return revisao(await r.text());
      }, prazoMs);
      if (valida(v)) return v;
    } catch {}
  }
  for (const nome of ["fetchLatestWaWebVersion", "fetchLatestBaileysVersion"]) {
    if (typeof lib[nome] !== "function") continue;
    try {
      const r = await limitada(
        (signal) => lib[nome]({ signal, timeout: prazoMs }),
        prazoMs,
      );
      if (r && !r.error && r.isLatest !== false && valida(r.version))
        return r.version;
    } catch {}
  }
  return undefined; // Preserva o default da própria biblioteca, sem inventar revisão.
}
module.exports = { resolver, revisao, valida, limitada };
