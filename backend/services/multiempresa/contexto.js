"use strict";
const { Op } = require("sequelize");
const falha = (message, status = 400) =>
  Object.assign(new Error(message), { status, publica: true });
function empresa(req) {
  const n = Number(req.user?.empresaId);
  if (!Number.isSafeInteger(n) || n < 1)
    throw falha("Empresa autenticada não identificada.", 403);
  return n;
}
function onde(req, where = {}) {
  return { [Op.and]: [where, { empresa_id: empresa(req) }] };
}
function limpar(body, Model) {
  const out = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (
      !Model.rawAttributes[k] ||
      [
        "id",
        "empresa_id",
        "empresaId",
        "createdAt",
        "updatedAt",
        "codigoComercial",
      ].includes(k)
    )
      continue;
    out[k] = v;
  }
  return out;
}
async function proprio(Model, id, emp, opts = {}) {
  if (id == null || id === "") return null;
  const r = await Model.findOne({ ...opts, where: { id, empresa_id: emp } });
  if (!r) throw falha("Registro não encontrado nesta empresa.", 404);
  return r;
}
function resposta(res, e) {
  if (e.name === "SequelizeUniqueConstraintError")
    return res
      .status(409)
      .json({ error: "Já existe um registro com estes dados nesta empresa." });
  if (e.name === "SequelizeValidationError")
    return res
      .status(400)
      .json({ error: "Confira os dados obrigatórios do cadastro." });
  if (!e.status) console.error("[Multiempresa]", e.name);
  return res
    .status(e.status || 500)
    .json({
      error: e.status ? e.message : "Não foi possível concluir a operação.",
    });
}
module.exports = { empresa, onde, limpar, proprio, resposta, falha };
