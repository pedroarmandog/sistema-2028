const { Comissao } = require("../models");
const { Profissional } = require("../models/Profissional");
const { Op } = require("sequelize");
const { Empresa } = require("../models");

// Helper: extrai empresa_id do cookie JWT (mesmo pattern do relatoriosRoutes)
async function getEmpresaIdFromReq(req) {
  return require("../services/multiempresa/contexto").empresa(req);
}

// Buscar profissionais e suas % para um perfil de produto
exports.porPerfil = async (req, res) => {
  try {
    if (!req.query.perfil)
      return res.status(400).json({ error: "Informe o perfil" });
    const empresa = await getEmpresaIdFromReq(req);
    const resultado = await require("../services/comissoes")
      .criar(require("../models"))
      .listar(empresa, req.query.perfil);
    res.json(resultado.regras);
  } catch (e) {
    console.error("[Comissoes] por-perfil", require("../services/comissoes/estrutura").diagnostico(e));
    res
      .status(e.status || 500)
      .json({
        error: e.status
          ? e.message
          : "Erro ao consultar profissionais do perfil.",
        ...(e.publica ? { code: e.code } : {}),
      });
  }
};

// Calcular o valor de comissão para um profissional numa venda
exports.calcular = async (req, res) => {
  try {
    const empresa = await getEmpresaIdFromReq(req);
    const { perfilProduto, profissionalId, profissionalNome, valor } =
      req.query;
    if (!perfilProduto || valor == null)
      return res
        .status(400)
        .json({ error: "Informe perfilProduto, profissionalId e valor." });
    const servico = require("../services/comissoes").criar(
      require("../models"),
    );
    const ctx = await servico.contexto(empresa);
    const pro = servico.responsavel(ctx, {
      profissionalId,
      profissional: profissionalNome,
    });
    if (!pro)
      return res
        .status(400)
        .json({
          error: "Selecione um profissional identificado nesta empresa.",
        });
    const { regras } = await servico.listar(empresa, perfilProduto);
    const regra = regras.find(
      (r) => String(r.profissionalId) === String(pro.id),
    );
    if (regra && regra.percentual == null)
      return res.status(422).json({error:"O profissional está vinculado, mas o percentual de comissão precisa ser definido."});
    const n = Number(valor);
    if (!Number.isFinite(n) || n < 0)
      return res.status(400).json({ error: "Valor inválido." });
    const percentual = regra?.percentual || 0;
    res.json({
      profissionalId: pro.id,
      profissionalNome: pro.nome,
      percentual,
      valorComissao: Math.round((Math.round(n * 100) * percentual) / 100) / 100,
    });
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Erro ao calcular comissão." });
  }
};

exports.getAll = async (req, res) => {
  try {
    const empresaId = await getEmpresaIdFromReq(req);
    if (!empresaId)
      return res.status(401).json({ error: "Empresa não identificada" });

    const comissoes = await Comissao.findAll({
      attributes: [
        "id",
        "perfilProduto",
        "perfilVendedor",
        "percentual",
        "empresa_id",
      ],
      where: { empresa_id: empresaId },
      order: [
        ["perfilProduto", "ASC"],
        ["perfilVendedor", "ASC"],
      ],
      limit: 2000,
    });
    const m = require("../models");
    await require("../services/comissoes/estrutura").preparar(m.RegraComissaoProfissional);
    const diretas = await m.RegraComissaoProfissional.findAll({
      where: { empresa_id: empresaId },
    });
    const perfis = await m.PerfilComissao.findAll({
      where: { empresa_id: empresaId },
    });
    const profissionais = await m.Profissional.findAll({
      where: { empresa_id: empresaId },
    });
    const configurados = new Set(diretas.map((r) => String(r.perfilProdutoId)));
    const nomesConfigurados = new Set(
      perfis
        .filter((p) => configurados.has(String(p.id)))
        .map((p) => p.perfilVendedor),
    );
    const registros = comissoes.filter(
      (c) => !nomesConfigurados.has(c.perfilProduto),
    );
    for (const r of diretas.filter((r) => r.ativo)) {
      const perfil = perfis.find(
          (p) => String(p.id) === String(r.perfilProdutoId),
        ),
        pro = profissionais.find(
          (p) => String(p.id) === String(r.profissionalId),
        );
      if (perfil && pro)
        registros.push({
          id: "vinculo-" + r.id,
          perfilProduto: perfil.perfilVendedor,
          perfilVendedor: pro.nome,
          profissionalId: pro.id,
          percentual: Number(r.percentual),
          empresa_id: empresaId,
        });
    }
    res.json(registros);
  } catch (error) {
    console.error("[Comissoes] listagem", require("../services/comissoes/estrutura").diagnostico(error));
    res.status(error.status || 500).json({
      error: error.publica ? error.message : "Erro ao buscar comissões",
      ...(error.publica ? { code: error.code } : {}),
    });
  }
};

exports.getById = async (req, res) => {
  try {
    const comissao = await Comissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!comissao) {
      return res.status(404).json({ error: "Comissão não encontrada" });
    }
    res.json(comissao);
  } catch (error) {
    console.error("Erro ao buscar comissão:", error);
    res.status(500).json({ error: "Erro ao buscar comissão" });
  }
};

exports.create = async (req, res) => {
  try {
    const empresaId = await getEmpresaIdFromReq(req);
    if (!empresaId)
      return res.status(401).json({ error: "Empresa não identificada" });

    const comissao = await Comissao.create({
      ...req.body,
      empresa_id: empresaId,
    });
    res.status(201).json(comissao);
  } catch (error) {
    console.error("Erro ao criar comissão:", error);
    res.status(500).json({ error: "Erro ao criar comissão" });
  }
};

exports.update = async (req, res) => {
  try {
    const comissao = await Comissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!comissao) {
      return res.status(404).json({ error: "Comissão não encontrada" });
    }
    const dados = { ...req.body };
    delete dados.empresa_id;
    delete dados.id;
    await comissao.update(dados);
    res.json(comissao);
  } catch (error) {
    console.error("Erro ao atualizar comissão:", error);
    res.status(500).json({ error: "Erro ao atualizar comissão" });
  }
};

exports.delete = async (req, res) => {
  try {
    const comissao = await Comissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!comissao) {
      return res.status(404).json({ error: "Comissão não encontrada" });
    }
    await comissao.destroy();
    res.json({ message: "Comissão deletada com sucesso" });
  } catch (error) {
    console.error("Erro ao deletar comissão:", error);
    res.status(500).json({ error: "Erro ao deletar comissão" });
  }
};

require("../services/multiempresa/guardaController")(module.exports);
