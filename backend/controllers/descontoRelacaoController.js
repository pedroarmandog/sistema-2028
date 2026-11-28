const M = require("../models").DescontoRelacao;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "perfilProduto",
  grupo: false,
  box: false,
});
module.exports.listarDescontoRelacoes = module.exports.getAll;
module.exports.buscarDescontoRelacao = module.exports.getById;
module.exports.criarDescontoRelacao = module.exports.create;
module.exports.atualizarDescontoRelacao = module.exports.update;
module.exports.deletarDescontoRelacao = module.exports.delete;
