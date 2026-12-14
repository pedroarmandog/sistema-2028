"use strict";
const { fn, col, where } = require("sequelize");
const falha = (message, status = 409) =>
  Object.assign(Error(message), { status, code: "COMPANY_LINK_UNRESOLVED" });
const cnpj = (v) => String(v || "").replace(/\D/g, "");
const condicao = (v) =>
  where(
    fn(
      "REPLACE",
      fn(
        "REPLACE",
        fn("REPLACE", fn("REPLACE", col("cnpj"), ".", ""), "/", ""),
        "-",
        "",
      ),
      " ",
      "",
    ),
    v,
  );
async function porCNPJ(Model, documento, options = {}) {
  const normal = cnpj(documento);
  if (normal.length !== 14) return [];
  return Model.findAll({
    where: condicao(normal),
    attributes: Model.rawAttributes.status
      ? ["id", "cnpj", "status", "data_vencimento", "limite_acessos"]
      : ["id", "cnpj", "ativa", "ativo"],
    limit: 2,
    ...options,
  });
}
async function gravar(ERP, painelId, empresaId, adminId, transaction) {
  const M = await require("./modelo").preparar(ERP.sequelize);
  const old = await M.findByPk(painelId, { transaction });
  if (old) {
    if (Number(old.empresa_id) !== Number(empresaId))
      throw falha(
        "Esta empresa administrativa já está vinculada a outro cadastro. O vínculo existente foi preservado.",
      );
    return old;
  }
  const outro = await M.findOne({
    where: { empresa_id: empresaId },
    transaction,
  });
  if (outro)
    throw falha(
      "A empresa do ERP já está vinculada a outro cadastro administrativo.",
    );
  try {
    return await M.create(
      { painel_id: painelId, empresa_id: empresaId, admin_id: adminId || null },
      { transaction },
    );
  } catch (e) {
    if (e.name === "SequelizeUniqueConstraintError")
      throw falha(
        "O vínculo foi alterado por outra operação. Atualize a tela.",
      );
    throw e;
  }
}
async function empresaDoPainel(ERP, painel, transaction) {
  const M = await require("./modelo").preparar(ERP.sequelize),
    v = await M.findByPk(painel.id, { transaction });
  if (v) {
    const e = await ERP.Empresa.findByPk(v.empresa_id, {
      attributes: ["id", "cnpj", "ativa", "ativo"],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!e)
      throw falha(
        "Empresa vinculada não encontrada no ERP. Confira o cadastro.",
      );
    return e;
  }
  if (cnpj(painel.cnpj).length !== 14)
    throw falha(
      "Confira o CNPJ ou selecione a empresa do ERP em Editar dados.",
    );
  const outros = await porCNPJ(ERP.EmpresaPainel, painel.cnpj, { transaction });
  if (outros.length !== 1 || Number(outros[0].id) !== Number(painel.id))
    throw falha(
      "Há mais de um cadastro administrativo para este CNPJ. Confira o vínculo em Editar dados.",
    );
  const empresas = await porCNPJ(ERP.Empresa, painel.cnpj, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (empresas.length !== 1)
    throw falha(
      "Não foi encontrado um vínculo único por CNPJ. Selecione explicitamente a empresa correta do ERP em Editar dados. Nenhuma empresa foi alterada.",
    );
  await gravar(ERP, painel.id, empresas[0].id, null, transaction);
  return empresas[0];
}
async function painelDaEmpresa(ERP, empresa) {
  const M = await require("./modelo").preparar(ERP.sequelize),
    v = await M.findOne({ where: { empresa_id: empresa.id } });
  if (v) {
    const p = await ERP.EmpresaPainel.findByPk(v.painel_id, {
      attributes: ["id", "cnpj", "status", "data_vencimento", "limite_acessos"],
    });
    if (!p)
      throw falha(
        "Cadastro administrativo vinculado não encontrado. Entre em contato com o suporte.",
      );
    return p;
  }
  if (cnpj(empresa.cnpj).length !== 14) return null;
  const paineis = await porCNPJ(ERP.EmpresaPainel, empresa.cnpj);
  if (!paineis.length) return null;
  const empresas = await porCNPJ(ERP.Empresa, empresa.cnpj);
  if (
    paineis.length !== 1 ||
    empresas.length !== 1 ||
    Number(empresas[0].id) !== Number(empresa.id)
  )
    throw falha(
      "Não foi possível validar o vínculo da empresa. Entre em contato com o suporte.",
    );
  const existente = await M.findByPk(paineis[0].id);
  if (existente && Number(existente.empresa_id) !== Number(empresa.id))
    throw falha("O cadastro administrativo já pertence a outra empresa.");
  if (!existente) {
    try {
      await M.create({ painel_id: paineis[0].id, empresa_id: empresa.id });
    } catch (e) {
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
      const confirmado = await M.findByPk(paineis[0].id);
      if (Number(confirmado?.empresa_id) !== Number(empresa.id))
        throw falha("Vínculo inconsistente. Entre em contato com o suporte.");
    }
  }
  return paineis[0];
}
module.exports = { empresaDoPainel, painelDaEmpresa, cnpj, porCNPJ, gravar };
