"use strict";
// Diagnóstico local somente de configuração/arquivos/SDK. Não conecta ao banco,
// não imprime variáveis de ambiente e não altera autorizações ou dependências.
function diagnosticar({ env = process.env } = {}) {
  const etapas = [];
  try {
    require("../connect/seguranca").origem(env.CONNECT_ORIGIN);
    etapas.push({ etapa: "origem", ok: true });
  } catch {
    etapas.push({
      etapa: "origem",
      ok: false,
      code: env.CONNECT_ORIGIN
        ? "CONNECT_ORIGIN_INVALID"
        : "CONNECT_CONFIG_PENDING",
    });
  }
  try {
    require("../connect").verificarSDK();
    etapas.push({ etapa: "sdk", ok: true });
  } catch (e) {
    etapas.push({ etapa: "sdk", ok: false, code: e.code || e.name });
  }
  for (const file of [
    "../connect/servico",
    "../connect/modelos",
    "../connect/consultas",
    "../connect/rotas",
    "../connect/ferramentas",
  ]) {
    try {
      require(file);
      etapas.push({ etapa: file.replace("../connect/", ""), ok: true });
    } catch (e) {
      etapas.push({
        etapa: file.replace("../connect/", ""),
        ok: false,
        code: e.code || e.name,
      });
    }
  }
  return {
    ok: etapas.every((e) => e.ok),
    etapas,
    banco:
      "Não consultado. O diagnóstico não verifica tabelas, login ou autorização externa.",
  };
}
if (require.main === module) {
  require("dotenv").config();
  const r = diagnosticar();
  console.log("DIAGNOSTICO_CONNECT:", JSON.stringify(r));
  if (!r.ok) process.exitCode = 1;
}
module.exports = { diagnosticar };
