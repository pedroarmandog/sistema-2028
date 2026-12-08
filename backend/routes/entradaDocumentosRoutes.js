"use strict";
const express = require("express"),
  X = require("../services/entradaFiscal");
const { exigePermissao } = require("../middleware/exigePermissao");
function criar(ERP, movimentos) {
  const r = express.Router(),
    s = X.criar(ERP);
  r.use(exigePermissao("compras.entrada"));
  const tratar = (fn) => async (req, res) => {
    try {
      if (
        !Number.isSafeInteger(Number(req.user?.empresaId)) ||
        Number(req.user.empresaId) < 1
      )
        throw X.erro("Empresa não identificada.", 403);
      res.set({
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      await fn(req, res);
    } catch (e) {
      res
        .status(e.status || 500)
        .json({
          error: e.status
            ? e.message
            : "Não foi possível recuperar o documento fiscal. Tente novamente.",
          erro: e.status
            ? e.message
            : "Não foi possível recuperar o documento fiscal. Tente novamente.",
        });
    }
  };
  r.get(
    "/:id/documento",
    tratar(async (req, res) =>
      res.json(await s.status(req.user.empresaId, req.params.id)),
    ),
  );
  r.get(
    "/:id/xml",
    tratar(async (req, res) => {
      const { n } = await s.original(req.user.empresaId, req.params.id);
      res.set({
        "Content-Type": "application/xml",
        "Content-Disposition": `attachment; filename="NFe-${n.chave}.xml"`,
      });
      res.send(n.bytes);
    }),
  );
  r.get(
    "/:id/danfe",
    tratar(async (req, res) => {
      const { n } = await s.original(req.user.empresaId, req.params.id);
      const bytes = await require("../services/entradaFiscal/danfe").gerar(n);
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="DANFE-${n.chave}.pdf"`,
      });
      res.send(bytes);
    }),
  );
  r.put(
    "/:id/xml",
    tratar(async (req, res) =>
      res.json(
        await s.vincular(
          req.user.empresaId,
          req.params.id,
          X.original(req.body.xmlOriginalBase64),
        ),
      ),
    ),
  );
  r.post(
    "/generate-danfe",
    tratar(async () => {
      throw X.erro(
        "Selecione uma entrada e utilize o XML original vinculado. Não é permitido gerar DANFE com dados fiscais enviados como JSON.",
        422,
      );
    }),
  );
  r.post(
    "/import-xml",
    tratar(async (req, res) => {
      const bytes = req.body.xmlOriginalBase64
        ? X.original(req.body.xmlOriginalBase64)
        : typeof req.body.content === "string"
          ? Buffer.from(req.body.content, "utf8")
          : null;
      const n = await X.analisar(bytes);
      await s.preparar();
      const existente = await ERP.Entrada.findOne({
        where: { empresa_id: req.user.empresaId, chaveAcesso: n.chave },
      });
      if (existente) {
        await s.vincular(req.user.empresaId, existente.id, bytes);
        return res.json({ ok: true, existente: true, saved: existente });
      }
      req.documentoFiscal = n;
      req.body = {
        ...X.rascunho(n),
        xmlOriginalBase64: bytes.toString("base64"),
      };
      await movimentos.gravarEntrada(req, res);
    }),
  );
  return r;
}
module.exports = { criar };
