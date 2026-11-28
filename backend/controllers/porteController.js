const M = require("../models").Porte;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "nome",
  grupo: false,
  box: false,
});
