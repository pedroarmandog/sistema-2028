const M = require("../models").Pelagem;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "nome",
  grupo: false,
  box: false,
});
