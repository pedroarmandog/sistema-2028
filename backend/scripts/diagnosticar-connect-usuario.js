"use strict";
async function diagnosticar(ERP, usuarioId, empresaId) {
  const V = require("../connect/seguranca"),
    uid = V.inteiro(usuarioId),
    emp = V.inteiro(empresaId);
  const u = await ERP.Usuario.findByPk(uid, {
    attributes: ["id", "grupoUsuario", "permissoes", "empresas", "ativo"],
  });
  if (!u || !V.membros(u).includes(emp))
    return { ok: false, code: "USER_NOT_IN_COMPANY" };
  const cfg = await require("../connect/modelos")
      .modelos(ERP.sequelize)
      .Config.findByPk(emp),
    acessos = require("../connect/acessosUsuarios").criar(ERP.sequelize),
    perfil = V.perfilUsuario(u),
    grant = await acessos.obter(emp, uid);
  return {
    empresa: emp,
    usuario: uid,
    usuario_ativo: u.ativo,
    grupo: u.grupoUsuario,
    formato_permissoes: perfil.formato,
    perfil_legado: perfil.legado,
    modulo_ativo: !!cfg?.ativo,
    modulos_empresa: V.json(cfg?.scopes),
    modulos_usuario: acessos.efetivos(u, grant),
    modulos_efetivos: acessos
      .efetivos(u, grant)
      .filter((x) => V.json(cfg?.scopes).includes(x)),
    concessao_individual: !!grant,
  };
}
if (require.main === module) {
  require("dotenv").config();
  const ERP = require("../models");
  diagnosticar(ERP, process.argv[2], process.argv[3])
    .then((r) => console.log("DIAGNOSTICO_CONNECT_USUARIO:", JSON.stringify(r)))
    .catch((e) => {
      console.error("Diagnóstico não concluído:", e.code || e.name);
      process.exitCode = 1;
    })
    .finally(() => ERP.sequelize.close());
}
module.exports = { diagnosticar };
