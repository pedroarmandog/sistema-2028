const M = require("../models").Box;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "descricao",
  grupo: false,
  box: true,
});
