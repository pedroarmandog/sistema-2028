const { PerfilComissao } = require("../models");

// Helper: extrai empresa_id do cookie JWT
async function getEmpresaIdFromReq(req) {
  return require("../services/multiempresa/contexto").empresa(req);
}

exports.getAll = async (req, res) => {
  try {
    const empresaId = await getEmpresaIdFromReq(req);
    if (!empresaId)
      return res.status(401).json({ error: "Empresa não identificada" });

    const where = { empresa_id: empresaId };
    if (req.query.tipo) where.tipo = req.query.tipo;
    const perfis = await PerfilComissao.findAll({
      where,
      order: [["perfilVendedor", "ASC"]],
    });
    res.json(perfis);
  } catch (error) {
    console.error("Erro ao buscar perfis de comissão:", error);
    res.status(500).json({ error: "Erro ao buscar perfis de comissão" });
  }
};

exports.getById = async (req, res) => {
  try {
    const perfil = await PerfilComissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!perfil) {
      return res
        .status(404)
        .json({ error: "Perfil de comissão não encontrado" });
    }
    res.json(perfil);
  } catch (error) {
    console.error("Erro ao buscar perfil de comissão:", error);
    res.status(500).json({ error: "Erro ao buscar perfil de comissão" });
  }
};

exports.create = async (req, res) => {
  try {
    const empresaId = await getEmpresaIdFromReq(req);
    if (!empresaId)
      return res.status(401).json({ error: "Empresa não identificada" });

    const perfil = await PerfilComissao.create({
      ...req.body,
      empresa_id: empresaId,
    });
    res.status(201).json(perfil);
  } catch (error) {
    console.error("Erro ao criar perfil de comissão:", error);
    res.status(500).json({ error: "Erro ao criar perfil de comissão" });
  }
};

exports.update = async (req, res) => {
  try {
    const perfil = await PerfilComissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!perfil) {
      return res
        .status(404)
        .json({ error: "Perfil de comissão não encontrado" });
    }
    const dados = { ...req.body };
    delete dados.empresa_id;
    delete dados.id;
    await perfil.update(dados);
    res.json(perfil);
  } catch (error) {
    console.error("Erro ao atualizar perfil de comissão:", error);
    res.status(500).json({ error: "Erro ao atualizar perfil de comissão" });
  }
};

exports.delete = async (req, res) => {
  try {
    const perfil = await PerfilComissao.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!perfil) {
      return res
        .status(404)
        .json({ error: "Perfil de comissão não encontrado" });
    }
    const Regra = require("../models").RegraComissaoProfissional;
    await require("../services/comissoes/estrutura").preparar(Regra);
    const membros = await require("../models").Profissional.count({
      where: { empresa_id: req.user.empresaId, perfilComissao: perfil.id },
    });
    if (membros) return res.status(409).json({error:"Este perfil está associado a profissionais. Altere seus vínculos antes de excluir o perfil."});
    if (
      Regra &&
      (await Regra.count({
        where: { empresa_id: req.user.empresaId, perfilProdutoId: perfil.id },
      }))
    )
      return res
        .status(409)
        .json({
          error:
            "Este perfil mantém vínculos de comissão e deve ser preservado. Edite as regras em Vincular profissionais.",
        });
    await perfil.destroy();
    res.json({ message: "Perfil de comissão deletado com sucesso" });
  } catch (error) {
    if (error.publica && error.code === "COMISSOES_ESTRUTURA_INDISPONIVEL")
      return res.status(503).json({error: error.message, code: error.code});
    console.error("Erro ao deletar perfil de comissão:", error);
    res.status(500).json({ error: "Erro ao deletar perfil de comissão" });
  }
};

require("../services/multiempresa/guardaController")(module.exports);
