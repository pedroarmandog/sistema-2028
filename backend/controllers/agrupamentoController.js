const M = require("../models").Agrupamento;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "name",
  grupo: false,
  box: false,
});
