"use strict";
const { DataTypes: D } = require("sequelize"),
  V = require("./seguranca");
function modelo(db) {
  return (
    db.models.ConnectAcessoUsuario ||
    db.define(
      "ConnectAcessoUsuario",
      {
        empresa_id: { type: D.INTEGER, primaryKey: true, allowNull: false },
        usuario_id: { type: D.INTEGER, primaryKey: true, allowNull: false },
        ativo: { type: D.BOOLEAN, allowNull: false, defaultValue: false },
        scopes: { type: D.JSON, allowNull: false, defaultValue: [] },
        ator_admin_id: { type: D.INTEGER, allowNull: false },
      },
      { tableName: "connect_acessos_usuarios" },
    )
  );
}
function criar(db) {
  const M = modelo(db);
  let pronta = false;
  async function preparada() {
    if (pronta) return true;
    const tables = await db.getQueryInterface().showAllTables();
    if (
      !tables.some(
        (x) =>
          String(typeof x === "object" ? x.tableName || x.table_name : x) ===
          M.getTableName(),
      )
    )
      return false;
    const desc = await db.getQueryInterface().describeTable(M.getTableName());
    if (Object.keys(M.rawAttributes).some((k) => !Object.hasOwn(desc, k)))
      throw V.erro(
        "Estrutura de permissões individuais incompatível.",
        503,
        "CONNECT_USER_SCHEMA_PENDING",
      );
    pronta = true;
    return true;
  }
  async function obter(emp, id) {
    if (!(await preparada())) return null;
    return M.findOne({ where: { empresa_id: emp, usuario_id: id } });
  }
  function efetivos(u, grant) {
    const p = V.perfilUsuario(u);
    if (!p.valido) return [];
    if (!grant) return p.base;
    if (!grant.ativo) return [];
    return V.json(grant.scopes).filter((s) => p.maximos.includes(s));
  }
  async function salvar(emp, u, body, admin, cfg) {
    V.chaves(body, ["ativo", "scopes"]);
    if (!(await preparada()))
      throw V.erro(
        "Prepare permissões individuais com node backend/scripts/preparar-connect.js.",
        503,
        "CONNECT_USER_SCHEMA_PENDING",
      );
    const p = V.perfilUsuario(u),
      sc = body.scopes;
    if (
      typeof body.ativo !== "boolean" ||
      !Array.isArray(sc) ||
      sc.length > 14 ||
      new Set(sc).size !== sc.length ||
      sc.some((s) => !p.maximos.includes(s) || !V.json(cfg?.scopes).includes(s))
    )
      throw V.erro(
        "Módulos fora das permissões do usuário ou da empresa.",
        403,
        "INVALID_SCOPE",
      );
    if (!u.ativo || !V.membros(u).includes(emp))
      throw V.erro("Usuário não encontrado nesta empresa.", 404);
    await M.upsert({
      empresa_id: emp,
      usuario_id: u.id,
      ativo: body.ativo,
      scopes: sc,
      ator_admin_id: V.inteiro(admin),
    });
    const row = await obter(emp, u.id);
    if (
      !row ||
      Boolean(row.ativo) !== body.ativo ||
      JSON.stringify([...V.json(row.scopes)].sort()) !==
        JSON.stringify([...sc].sort())
    )
      throw V.erro("Não foi possível confirmar as permissões gravadas.", 409);
    return row;
  }
  return { M, preparada, obter, efetivos, salvar };
}
module.exports = { modelo, criar };
