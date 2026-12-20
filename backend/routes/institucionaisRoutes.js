"use strict";
const express = require("express");
const path = require("node:path");

module.exports = function criarRotasInstitucionais() {
  const router = express.Router();
  const raiz = path.resolve(__dirname, "../../frontend/institucional");
  const documentos = [
    ["/termos-e-condicoes", "/institucional/termos-e-condicoes.html", "termos-e-condicoes.html"],
    ["/politica-de-privacidade", "/institucional/politica-de-privacidade.html", "politica-de-privacidade.html"],
  ];
  for (const [url, arquivoPublico, arquivo] of documentos) {
    router.get([url, arquivoPublico], (req, res, next) => {
      res.set("Cache-Control", "no-store");
      res.sendFile(path.join(raiz, arquivo), err => { if (err) next(err); });
    });
  }
  return router;
};
