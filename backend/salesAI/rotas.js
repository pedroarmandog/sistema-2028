"use strict";
const express = require("express"),
  multer = require("multer"),
  { Op } = require("sequelize"),
  crypto = require("node:crypto");
const R = require("./regras");
function rotas({ s, authAdmin, env = process.env }) {
  const r = express.Router(),
    limites = new Map();
  r.use(authAdmin, (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const ids = (env.SALES_AI_SUPER_ADMIN_IDS || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (!req.adminId || !ids.includes(String(req.adminId)))
      return res
        .status(403)
        .json({ erro: "Sales AI é exclusivo dos Super Admins autorizados." });
    if (env.SALES_AI_ENABLED !== "1")
      return res
        .status(503)
        .json({ erro: "Sales AI desativado neste servidor." });
    const now = Date.now(),
      bucket = limites.get(req.adminId) || { at: now, n: 0 };
    if (now - bucket.at > 60000) {
      bucket.at = now;
      bucket.n = 0;
    }
    if (++bucket.n > 150)
      return res
        .status(429)
        .json({ erro: "Aguarde antes de repetir a operação." });
    limites.set(req.adminId, bucket);
    next();
  });
  r.use(express.json({ limit: "1mb" }));
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };
  const publicMessage = (x) => {
    const v = x.toJSON();
    v.estado = require("./confirmacao").estadoPublico(x);
    if (x.dados?.erroEnvio)
      v.erroEnvio = require("./confirmacao").codigoSeguro(x.dados.erroEnvio);
    delete v.dados;
    return v;
  };
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1048576, files: 1, fields: 4 },
  }).single("arquivo");
  r.get(
    "/estado",
    wrap(async (q, p) =>
      p.json({
        config: await s.config(),
        chaveConfigurada: !!(await s.segredos()).groqKey,
        etapas: R.etapas,
        whatsapp: s.whatsapp.state(),
      }),
    ),
  );
  r.put(
    "/configuracoes",
    wrap(async (q, p) => p.json(await s.configurar(q.body, q.adminId))),
  );
  r.put(
    "/groq/chave",
    wrap(async (q, p) => {
      await s.chaveGroq(q.body.chave);
      p.json({ ok: true });
    }),
  );
  r.get(
    "/groq/modelos",
    wrap(async (q, p) => p.json(await s.groq.modelos())),
  );
  r.get(
    "/resumo",
    wrap(async (q, p) => p.json(await s.resumo())),
  );
  r.get(
    "/leads",
    wrap(async (q, p) => {
      const n = R.inteiro(q.query.limite || 100, 1, 500),
        offset = R.inteiro(q.query.offset || 0, 0, 100000),
        where = {};
      if (q.query.busca) {
        const v = "%" + R.texto(q.query.busca, 80).replace(/[%_\\]/g, "") + "%";
        where[Op.or] = ["nome", "empresa", "telefone"].map((k) => ({
          [k]: { [Op.like]: v },
        }));
      }
      if (q.query.etapa) where.etapa = R.texto(q.query.etapa, 40);
      p.json(
        await s.m.Lead.findAndCountAll({
          where,
          limit: n,
          offset,
          order: [
            ["updatedAt", "DESC"],
            ["id", "ASC"],
          ],
        }),
      );
    }),
  );
  r.get(
    "/leads/:id",
    wrap(async (q, p) => p.json(await s.get(s.m.Lead, q.params.id))),
  );
  r.post(
    "/leads",
    wrap(async (q, p) =>
      p.status(201).json(await s.salvarLead(q.body, null, q.adminId)),
    ),
  );
  r.put(
    "/leads/:id",
    wrap(async (q, p) =>
      p.json(await s.salvarLead(q.body, q.params.id, q.adminId)),
    ),
  );
  r.post(
    "/leads/:id/assumir",
    wrap(async (q, p) => p.json(await s.assumir(q.params.id))),
  );
  r.post(
    "/leads/:id/autorizar-novamente",
    wrap(async (q, p) => {
      if (q.body.confirmar !== true || !R.texto(q.body.evidencia, 500))
        throw R.erro("Registre nova autorização expressa e sua evidência.");
      const l = await s.get(s.m.Lead, q.params.id);
      await s.cancelar(l.id, "nova_autorizacao");
      await l.update({
        autorizacao: "autorizado",
        evidencia: R.texto(q.body.evidencia, 500),
        pausado: true,
      });
      await s.log("nova_autorizacao", l.id, { admin: q.adminId });
      p.json(l);
    }),
  );
  r.delete(
    "/leads/:id",
    wrap(async (q, p) => {
      const l = await s.get(s.m.Lead, q.params.id);
      await s.cancelar(l.id, "exclusao");
      await s.m.Message.destroy({ where: { leadId: l.id } });
      await s.m.Conversation.update(
        { leadId: null },
        { where: { leadId: l.id } },
      );
      if (l.autorizacao === "descadastrado")
        await l.update({
          nome: "Contato descadastrado",
          empresa: "",
          cidade: "",
          estado: "",
          historico: "",
          observacoes: "",
          resumo: "",
          etiquetas: [],
          pessoal: true,
          pausado: true,
        });
      else await l.destroy();
      p.json({ ok: true, descadastroPreservado: true });
    }),
  );
  r.post(
    "/importacao/arquivo",
    upload,
    wrap(async (q, p) => {
      if (!q.file) throw R.erro("Selecione o arquivo.");
      p.json(
        require("./importacao").arquivo(q.file.buffer, q.file.originalname),
      );
    }),
  );
  r.post(
    "/importacao/previa",
    wrap(async (q, p) =>
      p.json(
        await s.importar({ ...q.body, confirmar: false, admin: q.adminId }),
      ),
    ),
  );
  r.post(
    "/importacao/confirmar",
    wrap(async (q, p) => {
      if (q.body.confirmar !== true) throw R.erro("Confirme a importação.");
      p.json(await s.importar({ ...q.body, admin: q.adminId }));
    }),
  );
  r.get(
    "/conversas",
    wrap(async (q, p) => {
      const I = require("./identidade"),
        publica = (row) => ({
          ...row.toJSON(),
          telefoneDisponivel: !!I.pn(row.jid),
          telefone: I.pn(row.jid)?.split("@")[0] || null,
        });
      if (q.query.paginado !== "1")
        return p.json(
          (
            await s.m.Conversation.findAll({
              order: [
                ["ultimaMensagem", "DESC"],
                ["id", "ASC"],
              ],
              limit: 500,
            })
          ).map(publica),
        );
      const limit = R.inteiro(q.query.limite || 100, 1, 100),
        offset = R.inteiro(q.query.offset || 0, 0, 100000),
        where = {};
      if (q.query.busca) {
        const v = "%" + R.texto(q.query.busca, 80).replace(/[%_\\]/g, "") + "%";
        where[Op.or] = ["nome", "jid"].map((k) => ({ [k]: { [Op.like]: v } }));
      }
      const result = await s.m.Conversation.findAndCountAll({
        where,
        limit,
        offset,
        order: [
          ["ultimaMensagem", "DESC"],
          ["id", "ASC"],
        ],
      });
      p.json({ ...result, rows: result.rows.map(publica) });
    }),
  );
  r.get(
    "/sincronizacao",
    wrap(async (q, p) => p.json(await s.sincronizacao())),
  );
  r.post(
    "/conversas/importar",
    wrap(async (q, p) =>
      p.json(await s.importarConversa(q.body.ids, q.adminId)),
    ),
  );
  r.get(
    "/conversas/:id/mensagens",
    wrap(async (q, p) => {
      const c = await s.get(s.m.Conversation, q.params.id),
        where = c.leadId
          ? { [Op.or]: [{ conversationId: c.id }, { leadId: c.leadId }] }
          : { conversationId: c.id };
      p.json(
        (
          await s.m.Message.findAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: 100,
          })
        )
          .reverse()
          .map(publicMessage),
      );
    }),
  );
  r.post(
    "/leads/:id/enviar",
    wrap(async (q, p) =>
      p
        .status(202)
        .json(await s.manual(q.params.id, q.body.conteudos, q.body.confirmar)),
    ),
  );
  r.get(
    "/campanhas",
    wrap(async (q, p) =>
      p.json(
        await s.m.Campaign.findAll({
          order: [["createdAt", "DESC"]],
          limit: 200,
        }),
      ),
    ),
  );
  r.post(
    "/campanhas",
    wrap(async (q, p) => p.status(201).json(await s.salvarCampanha(q.body))),
  );
  r.put(
    "/campanhas/:id",
    wrap(async (q, p) => p.json(await s.salvarCampanha(q.body, q.params.id))),
  );
  r.post(
    "/campanhas/:id/acao",
    wrap(async (q, p) =>
      p.json(
        await s.estadoCampanha(
          q.params.id,
          q.body.acao,
          q.body.confirmar,
          q.adminId,
        ),
      ),
    ),
  );
  r.get(
    "/modelos",
    wrap(async (q, p) =>
      p.json(
        await s.m.Template.findAll({
          limit: 500,
          order: [["updatedAt", "DESC"]],
        }),
      ),
    ),
  );
  const saveTemplate = async (q, p) => {
    const v = {
      nome: R.texto(q.body.nome, 150),
      categoria: R.texto(q.body.categoria, 100),
      dados: {
        variantes: R.sequencia([
          {
            aposHoras: 1,
            conteudos: q.body.dados?.conteudos || [
              { texto: q.body.dados?.texto },
            ],
          },
        ])[0].conteudos,
      },
    };
    if (!v.nome) throw R.erro("Informe um nome.");
    const row = q.params.id
      ? await (await s.get(s.m.Template, q.params.id)).update(v)
      : await s.m.Template.create({ id: crypto.randomUUID(), ...v });
    p.json(row);
  };
  r.post("/modelos", wrap(saveTemplate));
  r.put("/modelos/:id", wrap(saveTemplate));
  r.delete(
    "/modelos/:id",
    wrap(async (q, p) => {
      await (await s.get(s.m.Template, q.params.id)).destroy();
      p.json({ ok: true });
    }),
  );
  r.get(
    "/midias",
    wrap(async (q, p) =>
      p.json(
        (
          await s.m.Media.findAll({
            limit: 500,
            order: [["createdAt", "DESC"]],
          })
        ).map((x) => {
          const v = x.toJSON();
          delete v.chave;
          return v;
        }),
      ),
    ),
  );
  r.post(
    "/midias",
    upload,
    wrap(async (q, p) => {
      if (!q.file) throw R.erro("Selecione a mídia.");
      let bytes = q.file.buffer;
      if (q.body.converterVoz === "true")
        bytes = await require("./midias").converterVoz(bytes, env);
      const row = await s.midias.salvar(
        bytes,
        q.file.originalname,
        q.body.categoria,
        q.body.voz === "true",
      );
      p.status(201).json({
        id: row.id,
        nome: row.nome,
        tipo: row.tipo,
        tamanho: row.tamanho,
        voz: row.voz,
      });
    }),
  );
  r.get(
    "/midias/:id/arquivo",
    wrap(async (q, p) => {
      const med = await s.midias.ler(q.params.id);
      p.set({
        "Content-Type": med.row.tipo,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": 'inline; filename="sales-ai-midia"',
        "Content-Security-Policy": "default-src 'none'; sandbox",
      }).send(med.bytes);
    }),
  );
  r.delete(
    "/midias/:id",
    wrap(async (q, p) => {
      const row = await s.get(s.m.Media, q.params.id);
      const jobs = await s.m.Followup.findAll({
        where: { estado: { [Op.in]: ["pendente", "enviando"] } },
      });
      if (
        jobs.some((j) => j.dados.conteudos?.some((c) => c.mediaId === row.id))
      )
        throw R.erro("A mídia está em uso por tarefas pendentes.", 409);
      const [campaigns, templates] = await Promise.all([
        s.m.Campaign.findAll(),
        s.m.Template.findAll(),
      ]);
      if (
        campaigns.some(
          (c) =>
            !["encerrada"].includes(c.estado) &&
            c.dados.sequencia?.some((st) =>
              st.conteudos.some((ct) => ct.mediaId === row.id),
            ),
        ) ||
        templates.some((t) =>
          t.dados.variantes?.some((ct) => ct.mediaId === row.id),
        )
      )
        throw R.erro(
          "Remova esta mídia dos modelos e campanhas antes de excluí-la.",
          409,
        );
      if (typeof s.midias.excluir !== "function")
        throw R.erro("Exclusão permanente de mídia indisponível.", 503);
      await s.midias.excluir(row);
      await s.m.Message.update(
        { mediaId: null },
        { where: { mediaId: row.id } },
      );
      p.json({ ok: true });
    }),
  );
  r.get(
    "/tarefas",
    wrap(async (q, p) =>
      p.json(
        await s.m.Followup.findAll({
          order: [["updatedAt", "DESC"]],
          limit: 200,
        }),
      ),
    ),
  );
  r.post(
    "/tarefas/:id/cancelar",
    wrap(async (q, p) => {
      const row = await s.get(s.m.Followup, q.params.id);
      if (row.estado === "enviando")
        throw R.erro("Envio em andamento; aguarde a confirmação.", 409);
      await row.update({ estado: "cancelado" });
      p.json({ ok: true });
    }),
  );
  r.get(
    "/logs",
    wrap(async (q, p) =>
      p.json(
        await s.m.Log.findAll({ order: [["createdAt", "DESC"]], limit: 200 }),
      ),
    ),
  );
  r.get(
    "/uso",
    wrap(async (q, p) =>
      p.json(await s.m.Usage.findAll({ order: [["dia", "DESC"]], limit: 30 })),
    ),
  );
  r.post(
    "/limpeza",
    wrap(async (q, p) => p.json(await s.limpar())),
  );
  r.post(
    "/whatsapp/:acao",
    wrap(async (q, p) => {
      const acao = q.params.acao;
      if (!["conectar", "desconectar", "esquecer"].includes(acao))
        throw R.erro("Ação inválida.");
      if (q.body.confirmar !== true)
        throw R.erro("Confirme a operação do WhatsApp comercial.");
      const cfg = await s.config();
      await s.configurar(
        { ...cfg, restaurarWhatsapp: acao === "conectar" },
        q.adminId,
      );
      if (acao === "conectar") {
        // O QR chega por evento. Não manter o POST aberto durante o pareamento.
        console.info("[Sales AI WhatsApp] solicitação=conectar recebida");
        void s.whatsapp.conectar().catch(() => {});
        return p.status(202).json(s.whatsapp.state());
      }
      p.json(await s.whatsapp.desconectar({ apagar: acao === "esquecer" }));
    }),
  );
  r.get(
    "/whatsapp",
    wrap(async (q, p) => p.json(s.whatsapp.state())),
  );
  r.post(
    "/simulador",
    wrap(async (q, p) => {
      const cfg = await s.config(),
        lead = {
          nome: "Lead de teste",
          empresa: "Pet shop de teste",
          cidade: "Belo Horizonte",
          segmento: "Banho e tosa",
          etapa: "novo",
          ...q.body.lead,
        };
      if (q.body.testarIA === true) {
        if (q.body.confirmarConsumo !== true)
          throw R.erro("Confirme o uso da franquia Groq no simulador.");
        p.json({
          simulacao: true,
          enviado: false,
          resposta: await s.groq.responder(lead, [
            { direcao: "entrada", texto: R.texto(q.body.resposta, 1000) },
          ]),
        });
        return;
      }
      p.json(require("./simulador").simular({ ...q.body, lead }, cfg));
    }),
  );
  r.use((e, q, p, n) => {
    if (p.headersSent) return n(e);
    p.status(e.code === "LIMIT_FILE_SIZE" ? 413 : e.status || 500).json({
      erro: e.publica
        ? e.message
        : e.code === "LIMIT_FILE_SIZE"
          ? "Arquivo acima do limite."
          : "Não foi possível executar a operação comercial.",
    });
  });
  return r;
}
module.exports = { rotas };
