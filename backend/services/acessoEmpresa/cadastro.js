"use strict";
const { Op } = require("sequelize"),
  V = require("./vinculo"),
  C = require("../../../frontend/components/venda-calculos");
const erro = (m, status = 400) => Object.assign(Error(m), { status });
const campos = [
  "nome_fantasia",
  "razao_social",
  "cnpj",
  "cep",
  "endereco",
  "email",
  "telefone",
  "valor_mensalidade",
  "data_vencimento",
];
function validar(body) {
  const dados = {};
  for (const k of campos)
    if (Object.hasOwn(body, k))
      dados[k] = typeof body[k] === "string" ? body[k].trim() : body[k];
  for (const k of [
    "nome_fantasia",
    "razao_social",
    "endereco",
    "telefone",
    "email",
  ])
    if (Object.hasOwn(dados, k)) {
      if (dados[k] != null && typeof dados[k] !== "string")
        throw erro("Campo inválido: " + k);
      if (String(dados[k] || "").length > 255)
        throw erro("Campo muito longo: " + k);
    }
  if (Object.hasOwn(dados, "nome_fantasia") && !dados.nome_fantasia)
    throw erro("Informe o nome da empresa.");
  if (Object.hasOwn(dados, "cnpj")) {
    dados.cnpj = V.cnpj(dados.cnpj);
    if (dados.cnpj.length !== 14) throw erro("Informe um CNPJ com 14 dígitos.");
  }
  if (Object.hasOwn(dados, "cep")) {
    dados.cep = String(dados.cep || "").replace(/\D/g, "");
    if (dados.cep && dados.cep.length !== 8)
      throw erro("CEP deve ter 8 dígitos.");
    dados.cep ||= null;
  }
  if (Object.hasOwn(dados, "email")) {
    dados.email ||= null;
    if (dados.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email))
      throw erro("E-mail inválido.");
  }
  if (Object.hasOwn(dados, "valor_mensalidade")) {
    try {
      const n = C.centavos(dados.valor_mensalidade);
      if (n < 0 || n > 9999999999) throw Error();
      dados.valor_mensalidade = n / 100;
    } catch {
      throw erro("Mensalidade inválida.");
    }
  }
  if (Object.hasOwn(dados, "data_vencimento")) {
    const d = new Date(dados.data_vencimento + "T12:00:00Z");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dados.data_vencimento) ||
      !Number.isFinite(+d) ||
      d.toISOString().slice(0, 10) !== dados.data_vencimento
    )
      throw erro("Vencimento inválido.");
  }
  return dados;
}
async function opcoes(ERP, id) {
  const p = await ERP.EmpresaPainel.findByPk(id);
  if (!p) throw erro("Empresa não encontrada.", 404);
  const M = await require("./modelo").preparar(ERP.sequelize),
    v = await M.findByPk(id),
    todos = await M.findAll({ attributes: ["painel_id", "empresa_id"] });
  const paineis = await ERP.EmpresaPainel.findAll({
    attributes: ["id", "cnpj"],
  });
  const candidatos = await ERP.Empresa.findAll({
    attributes: ["id", "nome", "cnpj", "email"],
    order: [["nome", "ASC"]],
  });
  return {
    empresa_sistema_id: v?.empresa_id || null,
    candidatos: candidatos.filter(
      (e) =>
        !paineis.some(
          (p) =>
            Number(p.id) !== Number(id) &&
            V.cnpj(p.cnpj).length === 14 &&
            V.cnpj(p.cnpj) === V.cnpj(e.cnpj),
        ) &&
        !todos.some(
          (x) =>
            Number(x.empresa_id) === Number(e.id) &&
            Number(x.painel_id) !== Number(id),
        ),
    ),
  };
}
async function atualizar(ERP, id, body, adminId) {
  if (!/^[1-9]\d*$/.test(String(id)))
    throw erro("Empresa não encontrada.", 404);
  const dados = validar(body),
    M = await require("./modelo").preparar(ERP.sequelize);
  return ERP.sequelize.transaction(async (transaction) => {
    const p = await ERP.EmpresaPainel.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!p) throw erro("Empresa não encontrada.", 404);
    const v = await M.findByPk(id, { transaction });
    let sistema = null;
    if (v)
      sistema = await ERP.Empresa.findByPk(v.empresa_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    if (
      Object.hasOwn(body, "empresa_sistema_id") &&
      body.empresa_sistema_id !== "" &&
      body.empresa_sistema_id != null
    ) {
      const target = Number(body.empresa_sistema_id);
      if (!Number.isSafeInteger(target) || target < 1)
        throw erro("Selecione uma empresa válida do ERP.");
      if (v && Number(v.empresa_id) !== target)
        throw erro(
          "O vínculo existente não pode ser trocado por esta edição.",
          409,
        );
      sistema = await ERP.Empresa.findByPk(target, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!sistema) throw erro("Empresa do ERP não encontrada.", 404);
      if (!v) {
        const donos = await V.porCNPJ(ERP.EmpresaPainel, sistema.cnpj, {
          transaction,
        });
        if (donos.some((d) => Number(d.id) !== Number(p.id)))
          throw erro(
            "A empresa selecionada corresponde ao CNPJ de outro cadastro administrativo.",
            409,
          );
      }
      await V.gravar(ERP, p.id, sistema.id, adminId, transaction);
    }
    if (!sistema) {
      const candidatos = await V.porCNPJ(ERP.Empresa, p.cnpj, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        }),
        paineis = await V.porCNPJ(ERP.EmpresaPainel, p.cnpj, { transaction });
      if (candidatos.length === 1 && paineis.length === 1) {
        sistema = candidatos[0];
        await V.gravar(ERP, p.id, sistema.id, adminId, transaction);
      }
    }
    if (Object.hasOwn(dados, "cnpj")) {
      const outros = await V.porCNPJ(ERP.EmpresaPainel, dados.cnpj, {
        transaction,
      });
      if (outros.some((e) => Number(e.id) !== Number(p.id)))
        throw erro("CNPJ já cadastrado em outra empresa administrativa.", 409);
      const empresas = await V.porCNPJ(ERP.Empresa, dados.cnpj, {
        transaction,
      });
      if (empresas.some((e) => !sistema || Number(e.id) !== Number(sistema.id)))
        throw erro(
          "Este CNPJ pertence a outro cadastro do ERP. Selecione a empresa correta antes de salvar.",
          409,
        );
    }
    if (sistema) {
      const patch = {};
      for (const [k, dest] of [
        ["cnpj", "cnpj"],
        ["nome_fantasia", "nome"],
        ["razao_social", "razaoSocial"],
        ["email", "email"],
        ["telefone", "telefone"],
      ])
        if (Object.hasOwn(dados, k)) patch[dest] = dados[k];
      if (Object.hasOwn(dados, "endereco") || Object.hasOwn(dados, "cep")) {
        const atual = await ERP.Empresa.findByPk(sistema.id, {
          attributes: ["id", "endereco"],
          transaction,
        });
        patch.endereco = {
          ...(atual.endereco && typeof atual.endereco === "object"
            ? atual.endereco
            : {}),
        };
        if (Object.hasOwn(dados, "endereco"))
          patch.endereco.rua = dados.endereco;
        if (Object.hasOwn(dados, "cep")) patch.endereco.cep = dados.cep;
      }
      await sistema.update(patch, { transaction });
    }
    await p.update(dados, { transaction });
    return { ...p.toJSON(), empresa_sistema_id: sistema?.id || null };
  });
}
module.exports = { atualizar, opcoes };
