"use strict";
const express = require("express"),
  multer = require("multer"),
  V = require("./validacao");
function criar(s, { authUser }) {
  const r = express.Router(),
    upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    }).single("arquivo");
  r.use(authUser);
  r.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (!req.user?.empresaId)
      return res.status(403).json({ erro: "Empresa autenticada ausente." });
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.get("X-PetHub-Clinica") !== "1"
    )
      return res
        .status(403)
        .json({ erro: "Reabra a página clínica para continuar." });
    next();
  });
  const wrap = (fn) => async (req, res) => {
    try {
      const data = await fn(req, res);
      if (data !== undefined && !res.headersSent) res.json(data);
    } catch (e) {
      if (!res.headersSent)
        res.status(e.status || 503).json({
          erro: e.status
            ? e.message
            : "Não foi possível concluir a operação clínica. Confira se a migração foi aplicada.",
        });
    }
  };
  r.get(
    "/automacoes",
    wrap((req) => s.modelosAutomacoes(req.user)),
  );
  r.put(
    "/automacoes/:tipo",
    wrap((req) => s.configurarAutomacao(req.user, req.params.tipo, req.body)),
  );
  r.get(
    "/menu",
    wrap((req) => s.navegacao(req.user)),
  );
  r.get(
    "/status",
    wrap((req) => s.contexto(req.user)),
  );
  r.get(
    "/central",
    wrap((req) => s.central(req.user, req.query)),
  );
  r.get(
    "/pacientes",
    wrap((req) => s.pacientes(req.user, req.query)),
  );
  r.get(
    "/pacientes/:id",
    wrap((req) => s.paciente(req.user, req.params.id)),
  );
  r.get(
    "/pacientes/:id/prontuario/pdf",
    wrap(async (req, res) => {
      const f = await s.exportarProntuario(req.user, req.params.id);
      res
        .type("application/pdf")
        .set({
          "Content-Disposition": "attachment; filename=prontuario.pdf",
          "X-Content-Type-Options": "nosniff",
        })
        .send(f.bytes);
    }),
  );
  r.get(
    "/pacientes/:id/anterior",
    wrap((req) => s.historicoAnterior(req.user, req.params.id, req.query)),
  );
  r.get(
    "/registros",
    wrap((req) => s.listarRegistros(req.user, req.query)),
  );
  r.get(
    "/registros/:id",
    wrap(async (req) => {
      await s.S.permitir(req.user);
      const r = await s.lerRegistro(req.user, req.params.id);
      return {
        ...r.row,
        controleId: r.idx.controle_id,
        agendamentoId: r.idx.agendamento_id,
      };
    }),
  );
  r.post(
    "/atendimentos",
    wrap((req) => s.iniciar(req.user, req.body)),
  );
  r.get(
    "/atendimentos/:id",
    wrap((req) => s.detalhe(req.user, req.params.id)),
  );
  r.put(
    "/atendimentos/:id",
    wrap((req) => s.salvar(req.user, req.params.id, req.body)),
  );
  r.post(
    "/atendimentos/:id/itens",
    wrap((req) => s.lancarItem(req.user, req.params.id, req.body)),
  );
  r.post(
    "/registros",
    wrap((req) => s.adicionar(req.user, req.body)),
  );
  r.put(
    "/registros/:id",
    wrap((req) => s.atualizarRegistro(req.user, req.params.id, req.body)),
  );
  r.post(
    "/registros/:id/agendar",
    wrap((req) => s.agendarRetorno(req.user, req.params.id, req.body)),
  );
  r.post(
    "/registros/:id/estornar",
    wrap((req) => s.estornarAplicacao(req.user, req.params.id, req.body)),
  );
  r.post(
    "/registros/:id/anexos",
    upload,
    wrap((req) => s.anexar(req.user, req.params.id, req.file)),
  );
  r.get(
    "/registros/:id/anexos/:arquivo",
    wrap(async (req, res) => {
      const f = await s.baixarAnexo(
        req.user,
        req.params.id,
        req.params.arquivo,
      );
      res
        .type(f.tipo)
        .set({
          "Content-Disposition": 'attachment; filename="anexo-clinico"',
          "X-Content-Type-Options": "nosniff",
        })
        .send(f.bytes);
    }),
  );
  r.get(
    "/cadastros",
    wrap((req) => s.listarCadastros(req.user, req.query)),
  );
  r.post(
    "/cadastros",
    wrap((req) => s.salvarCadastro(req.user, null, req.body)),
  );
  r.put(
    "/cadastros/:id",
    wrap((req) => s.salvarCadastro(req.user, req.params.id, req.body)),
  );
  r.get(
    "/catalogo",
    wrap((req) => s.catalogo(req.user, req.query)),
  );
  r.get(
    "/profissionais",
    wrap((req) => s.profissionais(req.user)),
  );
  r.put(
    "/registros/:id/compartilhar",
    wrap((req) => s.compartilharRegistro(req.user, req.params.id, req.body)),
  );
  r.get(
    "/habilitacoes",
    wrap((req) => s.habilitacoes(req.user)),
  );
  r.put(
    "/config",
    wrap((req) => s.configurar(req.user, req.body)),
  );
  r.get(
    "/documentos",
    wrap((req) => s.documentos(req.user, req.query)),
  );
  r.post(
    "/documentos",
    wrap((req) => s.emitirDocumento(req.user, req.body)),
  );
  r.get(
    "/documentos/:id/pdf",
    wrap(async (req, res) => {
      const f = await s.baixarDocumento(req.user, req.params.id);
      res
        .type("application/pdf")
        .set({
          "Content-Disposition": 'inline; filename="documento-clinico.pdf"',
          "X-Content-Type-Options": "nosniff",
        })
        .send(f.bytes);
    }),
  );
  r.put(
    "/documentos/:id/compartilhar",
    wrap((req) => s.compartilhar(req.user, req.params.id, req.body)),
  );
  r.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res
      .status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400)
      .json({ erro: "Envie um único PDF ou imagem de até 8 MB." });
  });
  return r;
}
module.exports = { criar };
