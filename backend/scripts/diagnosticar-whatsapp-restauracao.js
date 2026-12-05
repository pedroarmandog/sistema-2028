"use strict";
const crypto = require("node:crypto");
async function diagnosticar(db, env = process.env, agora = Date.now()) {
  const hex = env.WHATSAPP_AUTH_KEY || env.FISCAL_ENCRYPTION_KEY || "";
  if (!/^[0-9a-f]{64}$/i.test(hex))
    return {
      ok: false,
      codigo: "WA_AUTH_CONFIG",
      mensagem:
        "A chave de autenticação não está configurada no formato esperado. Preserve a chave já utilizada; não gere outra para uma sessão existente.",
    };
  const chave = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(hex, "hex"),
      Buffer.from("PetHub"),
      Buffer.from("WhatsApp/auth/v1"),
      32,
    ),
  );
  try {
    await db.getQueryInterface().describeTable("pethub_wa_auth");
    await db.getQueryInterface().describeTable("pethub_wa_signal");
  } catch {
    return {
      ok: false,
      codigo: "WA_AUTH_SCHEMA",
      mensagem:
        "Não foi possível consultar as tabelas de credenciais. Confira o banco e a instalação existente de persistência.",
    };
  }
  const [rows] = await db.query(
    "SELECT empresa, restaurar, validade, creds FROM pethub_wa_auth ORDER BY empresa LIMIT 5001",
    { logging: false },
  );
  if (rows.length > 5000)
    return {
      ok: false,
      codigo: "WA_AUTH_LIMIT",
      mensagem: "Diagnóstico excede limite de cinco mil sessões.",
    };
  const sessoes = rows.map((r) => {
    let legiveis = false,
      pareada = false;
    if (r.creds)
      try {
        const bytes = Buffer.from(r.creds),
          d = crypto.createDecipheriv(
            "aes-256-gcm",
            chave,
            bytes.subarray(0, 12),
          );
        d.setAAD(Buffer.from(JSON.stringify([String(r.empresa), "creds"])));
        d.setAuthTag(bytes.subarray(12, 28));
        const auth = JSON.parse(
          Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString(),
        );
        legiveis = true;
        pareada = !!(auth.registered || auth.me?.id);
      } catch {
        /* Nunca imprimir conteúdo de credenciais ou erros de decifragem. */
      }
    return {
      sessao: String(r.empresa),
      restauracao_habilitada: r.restaurar === true || Number(r.restaurar) === 1,
      credenciais_legiveis: legiveis,
      pareada,
      espera_posse_segundos: Math.max(
        0,
        Math.ceil((Number(r.validade) - agora) / 1000),
      ),
    };
  });
  return {
    ok: sessoes.every(
      (s) => !s.restauracao_habilitada || (s.credenciais_legiveis && s.pareada),
    ),
    total: sessoes.length,
    sessoes,
    mensagem:
      "Somente leitura: nenhuma conexão, alteração de sessão ou mensagem foi realizada. O monitor do backend tenta restaurar sessões habilitadas e pareadas após a liberação da posse.",
  };
}
if (require.main === module) {
  require("dotenv").config();
  const { sequelize } = require("../models/Cliente");
  diagnosticar(sequelize)
    .then((r) => {
      console.log(JSON.stringify(r, null, 2));
      if (!r.ok) process.exitCode = 1;
    })
    .catch(() => {
      console.error(
        "Não foi possível concluir o diagnóstico. Verifique a conexão com o banco.",
      );
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
module.exports = { diagnosticar };
