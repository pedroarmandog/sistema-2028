"use strict";
const S = require("./contexto"),
  { Op } = require("sequelize");
function membros(u) {
  let a = u?.empresas;
  for (let i = 0; i < 2 && typeof a === "string"; i++) {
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
  const col = db.getQueryInterface().quoteIdentifier("empresas");
  if (db.getDialect() === "sqlite") {
    let json = col;
    for (let i = 0; i < 2; i++)
      json = `CASE WHEN json_valid(${json}) THEN CASE WHEN json_type(${json})='text' AND json_valid(json_extract(${json},'$')) THEN json_extract(${json},'$') ELSE ${json} END ELSE '[]' END`;
    return db.literal(
      `EXISTS (SELECT 1 FROM json_each(${json}) j WHERE CAST(CASE WHEN j.type='object' THEN COALESCE(json_extract(j.value,'$.id'),json_extract(j.value,'$.empresaId')) ELSE j.value END AS INTEGER) = ${Number(emp)})`,
    );
  }
  let source = col;
  for (let i = 0; i < 2; i++)
    source = `CASE WHEN JSON_TYPE(${source})='STRING' AND JSON_VALID(JSON_UNQUOTE(${source})) THEN JSON_UNQUOTE(${source}) ELSE ${source} END`;
  const json = db.literal(source);
  return {
    [Op.or]: [
      emp,
      String(emp),
      { id: emp },
      { id: String(emp) },
      { empresaId: emp },
      { empresaId: String(emp) },
    ].map((v) => db.where(db.fn("JSON_CONTAINS", json, JSON.stringify(v)), 1)),
  };
}
async function gerenciar(req, Usuario) {
  const emp = S.empresa(req),
    u = await Usuario.findByPk(req.user.id, {
      attributes: ["id", "grupoUsuario", "permissoes", "empresas"],
    });
  if (!u || !membros(u).includes(emp)) throw S.falha("Acesso negado.", 403);
  if (!require("../usuariosEmpresa").gerencia(u))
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
  const source = u.toJSON ? u.toJSON() : u,
    b = {};
  for (const k of [
    "id",
    "nome",
    "usuario",
    "grupoUsuario",
    "profissionalId",
    "ativo",
    "permissoes",
    "createdAt",
    "updatedAt",
  ])
    if (source[k] !== undefined) b[k] = source[k];
  b.empresas = [emp];
  b.compartilhado = membros(u).length > 1;
  return b;
}
module.exports = { membros, filtro, gerenciar, alvo, dto };
