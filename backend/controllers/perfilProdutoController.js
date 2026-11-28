const M = require("../models").PerfilProduto;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "descricao",
  grupo: false,
  box: false,
});
module.exports.listarPerfisProduto = module.exports.getAll;
module.exports.buscarPerfilProduto = module.exports.getById;
module.exports.criarPerfilProduto = module.exports.create;
module.exports.atualizarPerfilProduto = module.exports.update;
module.exports.deletarPerfilProduto = module.exports.delete;
module.exports.debugPerfis = async (req, res) => {
  try {
    const empresa_id = require("../services/multiempresa/contexto").empresa(
      req,
    );
    const latest = await M.findAll({
      where: { empresa_id },
      limit: Math.min(100, Number(req.query.limit) || 10),
      order: [["createdAt", "DESC"]],
    });
    res.json({
      total: await M.count({ where: { empresa_id } }),
      latest,
      ...(req.query.all === "1" ? { all: latest } : {}),
    });
  } catch (e) {
    require("../services/multiempresa/contexto").resposta(res, e);
  }
};
