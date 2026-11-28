const M = require("../models").GrupoCliente;
module.exports = require("../services/multiempresa/catalogoCrud").criar(M, {
  nome: "nome",
  grupo: true,
  box: false,
});
