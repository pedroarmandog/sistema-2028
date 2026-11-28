const M = require("../models").Raca;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "nome",
  grupo: false,
  box: false,
});
