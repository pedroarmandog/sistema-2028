const express = require("express");
const router = express.Router();
const path = require("path");
const fs = require("fs");
const { Op } = require("sequelize");
const xml2js = require("xml2js");
const bodyParser = require("body-parser");

router.use(bodyParser.json({ limit: "10mb" }));
router.use(require("../../../middleware/authUser").authUser);

// Rotas manuais antigas usam o mesmo fluxo transacional do restante do ERP.
router.use((req, res, next) => {
  if (!/^\/manual(?:\/[^/]+)?\/?$/i.test(req.path)) return next();
  const original = req.url;
  req.url = "/entrada" + original;
  const canonico =
    require("../../../routes/movimentacoesEstoqueRoutes").criarRotas(
      require("../../../models"),
    );
  canonico.handle(req, res, (err) => {
    req.url = original;
    if (err) return next(err);
    res.status(405).json({ error: "Operação de entrada não disponível." });
  });
});

// Consulta autenticada: uma chave inexistente não produz nota simulada.
router.get("/", async (req, res, next) => {
  try {
    if (!req.query.chave)
      return res.json({ ok: true, module: "entrada-mercadoria" });
    const nota = await require("../../../models").Entrada.findOne({
      where: {
        chaveAcesso: String(req.query.chave),
        empresa_id: req.user.empresaId,
      },
    });
    if (!nota) return res.status(404).json({ error: "Nota não encontrada." });
    res.json({ ok: true, module: "entrada-mercadoria", nota });
  } catch (e) {
    next(e);
  }
});

// Endpoint: generate danfe buffer from posted nota data
router.post("/generate-danfe", async (req, res) => {
  try {
    const nota = req.body;
    const { generateDanfeBuffer } = require("../../dist/utils/danfeGenerator");
    const buffer = await generateDanfeBuffer(nota);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline; filename=danfe.pdf");
    res.send(buffer);
  } catch (err) {
    console.error("generate-danfe error", err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

// Endpoint: retornar DANFE por ID (GET /:id/danfe)
router.get("/:id/danfe", async (req, res) => {
  try {
    const id = req.params.id;
    let nota = null;

    // Tentar carregar a entrada do banco (Sequelize) quando disponível
    try {
      const modelsPath = path.join(__dirname, "..", "..", "..", "models");
      const models = require(modelsPath);
      const Entrada = models && models.Entrada ? models.Entrada : null;
      if (Entrada && typeof Entrada.findByPk === "function") {
        const row = await Entrada.findOne({
          where: { id, empresa_id: req.user.empresaId },
        });
        if (row) nota = typeof row.toJSON === "function" ? row.toJSON() : row;
      }
    } catch (dbErr) {
      console.warn(
        "GET /:id/danfe - falha ao buscar Entrada no DB:",
        dbErr && dbErr.message,
      );
    }

    if (!nota)
      return res
        .status(404)
        .json({ error: "Entrada não encontrada nesta empresa." });

    const { generateDanfeBuffer } = require("../../dist/utils/danfeGenerator");
    const buffer = await generateDanfeBuffer(nota);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename=danfe-${id}.pdf`);
    res.send(buffer);
  } catch (err) {
    console.error("GET /:id/danfe error", err);
    res
      .status(500)
      .send(
        "Erro ao gerar DANFE: " +
          (err && err.message ? err.message : String(err)),
      );
  }
});

// Importar XML (recebe { filename, content })
router.post("/import-xml", async (req, res) => {
  try {
    const payload = req.body;
    const filename =
      payload && payload.filename ? payload.filename : "unknown.xml";
    const content = payload && payload.content ? payload.content : "";
    const size = typeof content === "string" ? content.length : 0;
    // Tentar extrair dados do XML e persistir fornecedor no banco
    let fornecedorSaved = null;
    try {
      if (content && content.trim()) {
        const parsed = await xml2js.parseStringPromise(content, {
          explicitArray: true,
        });
        // procurar por node 'emit' contendo xNome e CNPJ
        function findEmit(obj) {
          if (!obj || typeof obj !== "object") return null;
          if (obj.emit) return obj.emit;
          for (const k of Object.keys(obj)) {
            const v = obj[k];
            if (Array.isArray(v)) {
              for (const item of v) {
                const r = findEmit(item);
                if (r) return r;
              }
            } else if (typeof v === "object") {
              const r = findEmit(v);
              if (r) return r;
            }
          }
          return null;
        }

        const emit = findEmit(parsed);
        let nome = null;
        let cnpj = null;
        try {
          if (emit) {
            const e = Array.isArray(emit) ? emit[0] : emit;
            nome = e.xNome && e.xNome[0] ? e.xNome[0] : nome;
            cnpj = e.CNPJ && e.CNPJ[0] ? e.CNPJ[0] : cnpj;
          }
        } catch (e) {
          /* ignore */
        }

        if (nome) {
          try {
            const Fornecedor = require(
              path.join(__dirname, "..", "..", "..", "models", "Fornecedor"),
            );
            let found = null;
            if (cnpj)
              found = await Fornecedor.findOne({
                where: { cnpj: cnpj, empresa_id: req.user.empresaId },
              });
            if (!found)
              found = await Fornecedor.findOne({
                where: { nome: nome, empresa_id: req.user.empresaId },
              });
            if (!found) {
              const created = await Fornecedor.create({
                nome: nome,
                empresa_id: req.user.empresaId,
                cnpj: cnpj || null,
              });
              fornecedorSaved = created;
            } else {
              fornecedorSaved = found;
            }
          } catch (err) {
            console.warn(
              "Erro ao persistir fornecedor durante import-xml:",
              err && err.message,
            );
          }
        }
      }
    } catch (errParse) {
      console.warn("import-xml parse error", errParse && errParse.message);
    }

    return res.json({
      ok: true,
      message: "XML recebido",
      filename,
      size,
      fornecedor: fornecedorSaved
        ? { id: fornecedorSaved.id, nome: fornecedorSaved.nome }
        : null,
    });
  } catch (err) {
    console.error("import-xml error", err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

// O cadastro, consulta, edição e estorno de entradas manuais são delegados acima.
// Não manter um segundo caminho que grave saldos sem transação e histórico.
module.exports = router;
