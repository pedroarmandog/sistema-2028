"use strict";
const crypto = require("node:crypto");
function cofre(env = process.env) {
  function chave() {
    const k = Buffer.from(env.SALES_AI_ENCRYPTION_KEY || "", "base64");
    if (k.length !== 32)
      throw Object.assign(
        Error("Configure SALES_AI_ENCRYPTION_KEY com 32 bytes em base64."),
        { status: 503, publica: true },
      );
    return k;
  }
  return {
    validar: chave,
    selar(v) {
      const iv = crypto.randomBytes(12),
        c = crypto.createCipheriv("aes-256-gcm", chave(), iv);
      c.setAAD(Buffer.from("pethub-sales-ai-v1"));
      const bytes = Buffer.concat([c.update(JSON.stringify(v)), c.final()]);
      return [
        "v1",
        iv.toString("base64"),
        c.getAuthTag().toString("base64"),
        bytes.toString("base64"),
      ].join(".");
    },
    abrir(s) {
      const [version, i, t, b] = s.split(".");
      if (version !== "v1") throw Error("Versão de segredo inválida.");
      const c = crypto.createDecipheriv(
        "aes-256-gcm",
        chave(),
        Buffer.from(i, "base64"),
      );
      c.setAAD(Buffer.from("pethub-sales-ai-v1"));
      c.setAuthTag(Buffer.from(t, "base64"));
      return JSON.parse(
        Buffer.concat([
          c.update(Buffer.from(b, "base64")),
          c.final(),
        ]).toString(),
      );
    },
  };
}
module.exports = { cofre };
