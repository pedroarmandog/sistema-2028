"use strict";
const S = require("./contexto"),
  { Op } = require("sequelize");
function membros(u) {
  let a = u?.empresas;
  if (typeof a === "string") {
    try {
      a = JSON.parse(a);
    } catch {
      return [];
    }
  }
  return Array.isArray(a)
    ? [
        ...new Set(
          a
            .map((x) =>
              Number(typeof x === "object" ? (x?.id ?? x?.empresaId) : x),
            )
            .filter((x) => Number.isSafeInteger(x) && x > 0),
        ),
      ]
    : [];
}
function filtro(Model, emp) {
  const db = Model.sequelize;
  if (db.getDialect() === "sqlite")
    return db.literal(
      `EXISTS (SELECT 1 FROM json_each("${Model.name}"."empresas") j WHERE CAST(CASE WHEN j.type='object' THEN COALESCE(json_extract(j.value,'$.id'),json_extract(j.value,'$.empresaId')) ELSE j.value END AS INTEGER) = ${Number(emp)})`,
    );
  return {
    [Op.or]: [
      emp,
      String(emp),
      { id: emp },
      { id: String(emp) },
      { empresaId: emp },
      { empresaId: String(emp) },
    ].map((v) =>
      db.where(
        db.fn("JSON_CONTAINS", db.col("empresas"), JSON.stringify(v)),
        1,
      ),
    ),
  };
}
async function gerenciar(req, Usuario) {
  const emp = S.empresa(req),
    u = await Usuario.findByPk(req.user.id, {
      attributes: ["id", "grupoUsuario", "permissoes", "empresas"],
    });
  if (!u || !membros(u).includes(emp)) throw S.falha("Acesso negado.", 403);
  let p = u.permissoes;
  if (typeof p === "string") {
    try {
      p = JSON.parse(p);
    } catch {
      p = [];
    }
  }
  const role = String(u.grupoUsuario || "").toLowerCase();
  if (
    !["admin", "master", "acesso total"].some((x) => role.includes(x)) &&
    !(
      Array.isArray(p) &&
      p.some((x) =>
        [
          "configuracao.usuario",
          "configuracao.usuarios",
          "usuario.gerenciar",
        ].includes(x),
      )
    )
  )
    throw S.falha("Sem permissão para gerenciar usuários.", 403);
  return u;
}
async function alvo(req, Usuario, { mutacao = false } = {}) {
  const emp = S.empresa(req),
    u = await Usuario.findByPk(req.params.id);
  if (!u || !membros(u).includes(emp))
    throw S.falha("Usuário não encontrado.", 404);
  if (mutacao && membros(u).some((x) => x !== emp))
    throw S.falha(
      "Conta com vínculos em outras empresas deve ser gerenciada pelo Admin central.",
      403,
    );
  return u;
}
function dto(u, emp) {
  const b = u.toJSON ? u.toJSON() : { ...u };
  delete b.senha;
  b.empresas = [emp];
  return b;
}
module.exports = { membros, filtro, gerenciar, alvo, dto };
