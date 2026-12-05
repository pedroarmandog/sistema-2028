"use strict";
const express = require("express"),
  V = require("./validacao"),
  { Op } = require("sequelize");
function criar(s, { authUser, authAdmin }) {
  const r = express.Router();
  r.use(express.json({ limit: "12mb" }));
  r.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers["x-pethub-relacionamento"] !== "1"
    )
      return res
        .status(403)
        .json({ erro: "Confirmação de origem necessária." });
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.get("host"))
          return res.status(403).json({ erro: "Origem não permitida." });
      } catch {
        return res.sendStatus(403);
      }
    }
    next();
  });
  const run = (fn) => async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (e) {
      res.status(e.status || 503).json({
        erro: e.status
          ? e.message
          : "Operação indisponível; verifique os módulos e a migração.",
      });
    }
  };
  r.use("/admin", authAdmin);
  r.get(
    "/admin/empresas",
    run(async (req, res) => {
      await s.pronto();
      const offset = V.inteiro(req.query.offset ?? 0, 0, 100000),
        empresas = await s.ERP.Empresa.findAll({
          attributes: ["id", "nome"],
          order: [["id", "ASC"]],
          limit: 100,
          offset,
        });
      const dados = [];
      const users = await s.ERP.Usuario.findAll({
        attributes: ["id", "nome", "empresas", "ativo"],
      });
      for (const e of empresas) {
        const c = await s.config(e.id);
        dados.push({
          id: e.id,
          nome: e.nome,
          config: c ? { ativo: c.ativo, ...V.json(c.dados) } : { ativo: false },
          usuarios: users
            .filter(
              (u) =>
                u.ativo &&
                require("../connect/seguranca").membros(u).includes(e.id),
            )
            .map((u) => ({ id: u.id, nome: u.nome })),
        });
      }
      res.json({ empresas: dados, mais: empresas.length === 100, offset });
    }),
  );
  r.patch(
    "/admin/empresas/:id",
    run(async (req, res) =>
      res.json(
        await s.salvarConfig(
          V.inteiro(req.params.id),
          req.body,
          req.adminId || null,
        ),
      ),
    ),
  );
  r.use((req, res, next) =>
    req.path.startsWith("/admin") ? next() : authUser(req, res, next),
  );
  r.use((req, res, next) => {
    req.rel = {
      empresa: Number(req.user?.empresaId),
      usuario: Number(req.user?.id),
    };
    next();
  });
  r.get(
    "/status",
    run(async (req, res) => {
      const c = await s.config(req.rel.empresa);
      await s.usuario(req.rel.empresa, req.rel.usuario);
      const d = V.json(c?.dados);
      res.json({
        ativo: !!c?.ativo,
        capacidades: Object.fromEntries(
          require("./servico").CAPACIDADES.map((k) => [k, !!d[k]]),
        ),
        permissoes: d.permissoes?.[req.rel.usuario] || [],
        filtros: require("./segmentacao").permitidos,
      });
    }),
  );
  r.post(
    "/segmentacoes",
    run(async (req, res) =>
      res.status(201).json(await s.segmentar(req.rel, req.body)),
    ),
  );
  r.get(
    "/segmentacoes",
    run(async (req, res) => {
      await s.permitir(req.rel, "segmentar", "segmentacao");
      res.json(
        await s.m.Segmentacao.findAll({
          where: { empresa_id: req.rel.empresa },
          attributes: ["id", "nome", "filtros", "updatedAt"],
          order: [["updatedAt", "DESC"]],
          limit: 100,
        }),
      );
    }),
  );
  r.post(
    "/segmentacoes/:id/atualizar",
    run(async (req, res) =>
      res.json(await s.atualizarSegmentacao(req.rel, req.params.id)),
    ),
  );
  r.get(
    "/segmentacoes/:id/exportar",
    run(async (req, res) => {
      await s.permitir(req.rel, "exportar", "segmentacao");
      const seg = await s.propria(
        s.m.Segmentacao,
        req.rel.empresa,
        req.params.id,
      );
      const result = await require("./segmentacao").executar(
        s,
        req.rel.empresa,
        V.json(seg.filtros),
      );
      const cell = (v) =>
        '"' +
        String(v ?? "")
          .replace(/^[=+@-]/, "'")
          .replace(/"/g, '""') +
        '"';
      res
        .type("text/csv")
        .set("Content-Disposition", 'attachment; filename="segmentacao.csv"')
        .send(
          "\uFEFF" +
            [
              ["ID", "Nome", "Última compra", "Valor gasto", "Elegível"],
              ...result.registros.map((x) => [
                x.cliente_id,
                x.nome,
                x.ultima_compra,
                x.valor_gasto,
                x.elegivel,
              ]),
            ]
              .map((a) => a.map(cell).join(";"))
              .join("\r\n"),
        );
      await s.auditar(req.rel, "segmentacao_exportada", seg.id, {
        quantidade: result.quantidade,
      });
    }),
  );
  r.get(
    "/campanhas",
    run(async (req, res) => {
      await s.permitir(req.rel, "consultar");
      res.json(
        await s.m.Campanha.findAll({
          where: { empresa_id: req.rel.empresa },
          attributes: ["id", "campanha_id", "estado", "versao", "updatedAt"],
          order: [["updatedAt", "DESC"]],
          limit: 100,
        }),
      );
    }),
  );
  r.post(
    "/campanhas",
    run(async (req, res) =>
      res.status(201).json(await s.campanhas.nova(req.rel, req.body)),
    ),
  );
  for (const [method, path, fn] of [
    ["get", "", s.campanhas.visualizar],
    ["patch", "", s.campanhas.editar],
    ["post", "/aprovar", s.campanhas.aprovar],
    ["post", "/executar", s.campanhas.executar],
    ["post", "/cancelar", s.campanhas.cancelar],
  ])
    r[method](
      "/campanhas/:id" + path,
      run(async (req, res) =>
        res.json(await fn(req.rel, req.params.id, req.body)),
      ),
    );
  r.post(
    "/imagem",
    run(async (req, res) => {
      await s.permitir(req.rel, "criar");
      V.chaves(req.body, ["base64"]);
      if (
        typeof req.body.base64 !== "string" ||
        !/^data:image\/(png|jpeg|webp);base64,/.test(req.body.base64) ||
        req.body.base64.length > 11e6
      )
        throw V.erro("Envie PNG, JPEG ou WebP de até 8 MB.");
      const bytes = Buffer.from(req.body.base64.split(",")[1], "base64");
      if (bytes.length > 8e6) throw V.erro("Imagem excede 8 MB.");
      res
        .status(201)
        .json(
          await s.midias.salvar(
            req.rel.empresa,
            bytes,
            "marketing-relacionamento",
            { publico: false },
          ),
        );
    }),
  );
  r.post(
    "/atendimentos/:id/iniciar",
    run(async (req, res) => {
      await s.permitir(req.rel, "executar", "automacoes");
      const id = V.inteiro(req.params.id),
        ag = await s.ERP.Agendamento.findOne({
          where: { id, empresa_id: req.rel.empresa },
        });
      if (!ag) throw V.erro("Atendimento não encontrado.", 404);
      if (ag.status !== "checkin")
        throw V.erro("Confirme a chegada antes de iniciar o atendimento.", 409);
      await s.automacoes.seed(req.rel.empresa);
      const e = await s.automacoes.registrar(
        req.rel.empresa,
        "atendimento_iniciado",
        id,
        String(id),
        { agendamento_id: id },
      );
      if (!e)
        throw V.erro(
          "Ative a automação Atendimento iniciado em Marketing.",
          409,
        );
      await s.auditar(req.rel, "atendimento_iniciado", String(id));
      res.json({ id: e.id, estado: e.estado });
    }),
  );
  r.get(
    "/extratos/:id",
    run(async (req, res) => {
      await s.permitir(req.rel, "consultar", "automacoes");
      const x = await require("./extrato").consultar(
        s,
        req.rel.empresa,
        req.params.id,
      );
      res.json({
        ...x,
        mensagem: V.substituir(
          require("./extrato").padrao,
          require("./extrato").variaveis(x),
        ),
      });
    }),
  );
  r.post(
    "/extratos/:id/enviar",
    run(async (req, res) => {
      await s.permitir(req.rel, "executar", "automacoes");
      const x = await require("./extrato").consultar(
        s,
        req.rel.empresa,
        req.params.id,
      );
      await s.automacoes.seed(req.rel.empresa);
      const e = await s.automacoes.registrar(
        req.rel.empresa,
        "extrato_pacote",
        x.contrato_id,
        "manual:" +
          x.contrato_id +
          ":" +
          V.hash({
            historico: x.historico,
            agendados: x.agendados,
            estado: x.estado,
            validade: x.validade,
          }),
        { contrato_id: x.contrato_id },
      );
      if (!e)
        throw V.erro(
          "Ative a automação Extrato atualizado do pacote em Marketing.",
          409,
        );
      res.json({ id: e.id, estado: e.estado });
    }),
  );
  r.get(
    "/automacoes",
    run(async (req, res) => {
      await s.permitir(req.rel, "consultar", "automacoes");
      await s.automacoes.seed(req.rel.empresa);
      const modelos = require("./automacoes").modelos;
      res.json({
        modelos: await s.ERP.MensagemAutomatica.findAll({
          where: {
            empresaId: req.rel.empresa,
            tipo: { [Op.in]: modelos.map((x) => x.tipo) },
          },
        }),
        padroes: modelos,
        variaveis: Object.keys(
          require("./extrato").variaveis({
            cliente: { nome: "" },
            pet: { nome: "" },
            empresa: { nome: "" },
            servicos: [],
            historico: [],
            agendados: [],
            valor: 0,
          }),
        ),
      });
    }),
  );
  r.patch(
    "/automacoes/:id",
    run(async (req, res) => {
      await s.permitir(req.rel, "criar", "automacoes");
      V.chaves(req.body, [
        "ativo",
        "conteudo",
        "configuracaoEnvio",
        "restaurar",
      ]);
      const tpl = await s.ERP.MensagemAutomatica.findOne({
          where: { id: V.inteiro(req.params.id), empresaId: req.rel.empresa },
        }),
        padrao = require("./automacoes").modelos.find(
          (x) => x.tipo === tpl?.tipo,
        );
      if (!padrao) throw V.erro("Automação não encontrada.", 404);
      const b = req.body,
        cfg = b.configuracaoEnvio || V.json(tpl.configuracaoEnvio);
      V.chaves(cfg, ["atrasoMinutos", "diasAntes", "hora", "limiar"]);
      V.inteiro(cfg.atrasoMinutos ?? 0, 0, 43200);
      V.inteiro(cfg.diasAntes ?? 3, 0, 90);
      V.inteiro(cfg.limiar ?? 1, 1, 100);
      if (cfg.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(cfg.hora))
        throw V.erro("Horário inválido.");
      if (b.ativo !== undefined && typeof b.ativo !== "boolean")
        throw V.erro("Ativação inválida.");
      res.json(
        await tpl.update({
          ativo: b.ativo ?? tpl.ativo,
          conteudo: b.restaurar
            ? padrao.conteudo
            : b.conteudo === undefined
              ? tpl.conteudo
              : V.texto(b.conteudo, 10000),
          configuracaoEnvio: cfg,
        }),
      );
      await s.auditar(req.rel, "automacao_alterada", String(tpl.id));
    }),
  );
  r.get(
    "/historico",
    run(async (req, res) => {
      await s.permitir(req.rel, "consultar", "automacoes");
      const rows = await s.m.Evento.findAll({
        where: { empresa_id: req.rel.empresa },
        order: [["createdAt", "DESC"]],
        limit: 100,
      });
      const envios = await s.ERP.EnvioAgendado.findAll({
        where: {
          empresaId: req.rel.empresa,
          id: { [Op.in]: rows.map((x) => x.envio_id).filter(Boolean) },
        },
        attributes: ["id", "status", "erroMensagem", "dataEnvio"],
      });
      res.json(
        rows.map((x) => ({
          id: x.id,
          tipo: x.tipo,
          referencia: x.referencia,
          estado: envios.find((e) => e.id === x.envio_id)?.status || x.estado,
          erro:
            envios.find((e) => e.id === x.envio_id)?.erroMensagem ||
            V.json(x.dados).erro ||
            V.json(x.dados).motivo,
          createdAt: x.createdAt,
        })),
      );
    }),
  );
  return r;
}
module.exports = { criar };
