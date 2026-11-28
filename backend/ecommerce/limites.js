"use strict";
const { isIP } = require("node:net");
// Escopo exclusivo do canal online; não altera trust proxy, cookies ou a autenticação do ERP.
function clienteIP(req, env = process.env) {
  const fallback = req.ip || req.socket?.remoteAddress || "local";
  const hops = Number(
    env.ECOMMERCE_PROXY_HOPS ?? (env.RENDER_SERVICE_ID ? 1 : 0),
  );
  if (!Number.isInteger(hops) || hops < 1 || hops > 4) return fallback;
  const values = String(req.headers?.["x-forwarded-for"] || "")
      .split(",")
      .map((s) => s.trim()),
    candidate = values[values.length - hops];
  return isIP(candidate || "") ? candidate : fallback;
}
module.exports = { clienteIP };
