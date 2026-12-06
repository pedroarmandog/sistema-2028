"use strict";
const express = require("express"),
  { Op } = require("sequelize"),
  V = require("./validacao");
function criar(s, { authUser, authAdmin }) {
  const gestor = express.Router(),
    admin = express.Router();
  const wrap = (fn) => async (req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      await fn(req, res);
    } catch (e) {
      if (!e.status) console.error("[Planos e Pacotes]", e.name, e.message);
      res.status(e.status || 500).json({
        erro: e.status ? e.message : "Não foi possível concluir a operação.",
      });
    }
  };
  const emp = (req) => {
    const n = Number(req.user?.empresaId);
    if (!Number.isSafeInteger(n) || n < 1)
      throw V.falha("Empresa autenticada ausente.", 403);
    return n;
  };
  const permissao =
    (...keys) =>
    async (req, res, next) => {
      try {
        const u = await s.ERP.Usuario.findByPk(req.user.id, {
          attributes: ["grupoUsuario", "permissoes"],
        });
        const p = V.json(u?.permissoes, []),
          admin = [
            "AcessoTotal",
            "Acesso Total",
            "Administrador",
            "Admin",
          ].includes(u?.grupoUsuario);
        if (
          admin ||
          (keys.every((k) => k !== "atendimento.planos.estornar") &&
            (!Array.isArray(p) || !p.length)) ||
          keys.some((k) => p.includes(k))
        )
          return next();
        res.status(403).json({ erro: "Sem permissão para esta operação." });
      } catch (e) {
        res
          .status(503)
          .json({ erro: "Não foi possível verificar as permissões." });
      }
    };
  gestor.use(authUser);
  gestor.use(
    permissao(
      "atendimento.contratos",
      "atendimento.agenda",
      "atendimento.planos",
    ),
  );
  admin.use(authAdmin);
  async function painel(id) {
    const p = await s.ERP.EmpresaPainel.findByPk(V.inteiro(id));
    if (!p) throw V.falha("Empresa administrativa não encontrada.", 404);
    const cnpj = String(p.cnpj || "").replace(/\D/g, "");
    if (cnpj.length !== 14)
      throw V.falha(
        "Associe o CNPJ da empresa antes de liberar o módulo.",
        409,
      );
    const rows = await s.ERP.Empresa.findAll({
      where: { cnpj: { [Op.in]: [cnpj, p.cnpj] } },
      attributes: ["id"],
    });
    if (rows.length !== 1)
      throw V.falha("Vínculo entre painel e ERP ausente ou ambíguo.", 409);
    return rows[0].id;
  }
  admin.get(
    "/empresas/:id",
    wrap(async (req, res) => {
      const id = await painel(req.params.id),
        cfg = await s.config(id, undefined, false);
      res.json({
        empresa_id: id,
        liberado: !!cfg.registro?.liberado,
        ativo: cfg.registro?.ativo !== false,
      });
    }),
  );
  admin.put(
    "/empresas/:id",
    wrap(async (req, res) => {
      const id = await painel(req.params.id);
      if (typeof req.body.liberado !== "boolean")
        throw V.falha("Informe a liberação do módulo.");
      await s.trans(id, async (t) => {
        await s.config(id, t, false);
        const [c] = await s.m.Config.findOrCreate({
          where: { empresa_id: id },
          defaults: { liberado: false, ativo: true, dados: {} },
          ...s.opts(t),
        });
        await c.update({ liberado: req.body.liberado }, s.opts(t));
        await s.audit(
          id,
          null,
          "liberacao_comercial",
          id,
          {
            liberado: req.body.liberado,
            admin: req.adminId || req.admin?.id || "admin autenticado",
          },
          t,
        );
      });
      res.json({ ok: true });
    }),
  );
  gestor.get(
    "/config",
    wrap(async (req, res) => {
      const c = await s.config(emp(req), undefined, false);
      const { registro, ...dados } = c;
      res.json({
        liberado: !!registro?.liberado,
        ativo: registro?.ativo !== false,
        dados,
      });
    }),
  );
  gestor.put(
    "/config",
    permissao("atendimento.planos.configuracoes", "configuracoes.empresa"),
    wrap(async (req, res) => {
      const id = emp(req),
        b = req.body,
        d = {};
      for (const k of [
        "mensagemRelatorio",
        "mensagemRenovacao",
        "agradecimento",
      ])
        if (b[k] != null) d[k] = V.texto(b[k], 4000);
      for (const k of ["autoRelatorio", "fotos"])
        if (b[k] != null) d[k] = b[k] === true;
      for (const k of ["checkin", "checkout"])
        if (b[k] != null) {
          if (!Array.isArray(b[k]) || b[k].length > 50)
            throw V.falha("Checklist inválido.");
          d[k] = b[k].map((x) => V.texto(x, 180)).filter(Boolean);
        }
      if (b.lembretes) {
        if (!Array.isArray(b.lembretes) || b.lembretes.length > 20)
          throw V.falha("Regras de lembretes inválidas.");
        d.lembretes = [...new Set(b.lembretes.map(String))];
        if (
          d.lembretes.some(
            (x) =>
              ![
                "7",
                "5",
                "3",
                "2",
                "1",
                "0",
                "-1",
                "-3",
                "-7",
                "saldo",
                "esgotado",
              ].includes(x),
          )
        )
          throw V.falha("Prazo de lembrete inválido.");
      }
      if (b.corRelatorio != null) {
        if (!/^#[0-9a-f]{6}$/i.test(b.corRelatorio))
          throw V.falha("Cor inválida.");
        d.corRelatorio = b.corRelatorio;
      }
      if (b.hora) d.hora = V.hora(b.hora);
      if (b.capacidade) d.capacidade = V.inteiro(b.capacidade, 1, 100);
      if (b.duracao) d.duracao = V.inteiro(b.duracao, 5, 720);
      await s.trans(id, async (t) => {
        const c = await s.config(id, t, false);
        if (!c.registro?.liberado) throw V.falha("Módulo não liberado.", 403);
        await c.registro.update(
          {
            ativo: b.ativo === undefined ? c.registro.ativo : b.ativo === true,
            dados: { ...V.json(c.registro.dados), ...d },
          },
          s.opts(t),
        );
        await s.audit(id, req.user.id, "configuracao", id, {}, t);
      });
      res.json({ ok: true });
    }),
  );
  gestor.get(
    "/busca/:tipo",
    wrap(async (req, res) => {
      const id = emp(req);
      await s.config(id);
      const tabela = {
        clientes: s.ERP.Cliente,
        pets: s.ERP.Pet,
        servicos: s.ERP.Produto,
        profissionais: s.ERP.Profissional,
      }[req.params.tipo];
      if (!tabela) throw V.falha("Busca inválida.");
      const where = { empresa_id: id };
      if (req.query.q)
        Object.assign(
          where,
          require("../services/buscaItens").condicaoBuscaCampos(
            V.texto(req.query.q, 100),
            ["nome"],
          ) || {},
        );
      if (req.params.tipo === "pets" && req.query.clienteId)
        where.cliente_id = V.inteiro(req.query.clienteId);
      if (req.params.tipo === "servicos")
        where.tipo = { [Op.in]: ["servico", "serviço", "Serviço", "Servico"] };
      const attributes =
        req.params.tipo === "servicos"
          ? ["id", "nome", "preco", "tipo"]
          : req.params.tipo === "pets"
            ? ["id", "nome", "cliente_id"]
            : ["id", "nome"];
      const o = {
        where,
        attributes,
        order: [["nome", "ASC"]],
        limit: 100,
        offset: V.inteiro(req.query.offset || 0, 0, 1000000),
      };
      const rows =
        req.params.tipo === "servicos"
          ? await require("../services/consultaItensCompativel").consultarItens(
              tabela,
              "findAll",
              o,
            )
          : await tabela.findAll(o);
      res.json({
        itens: rows,
        proximo: rows.length === 100 ? o.offset + 100 : null,
      });
    }),
  );
  gestor.get(
    "/planos",
    wrap(async (req, res) => {
      const c = await s.config(emp(req), undefined, false);
      if (!c.registro?.liberado) throw V.falha("Módulo não liberado.", 403);
      res.json(
        await s.m.Plano.findAll({
          where: { empresa_id: emp(req) },
          order: [["nome", "ASC"]],
        }),
      );
    }),
  );
  gestor.post(
    "/planos",
    permissao("atendimento.contratos", "atendimento.planos.gerenciar"),
    wrap(async (req, res) =>
      res
        .status(201)
        .json(await s.salvarPlano(emp(req), req.body, null, req.user.id)),
    ),
  );
  gestor.put(
    "/planos/:id",
    permissao("atendimento.contratos", "atendimento.planos.gerenciar"),
    wrap(async (req, res) =>
      res.json(
        await s.salvarPlano(emp(req), req.body, req.params.id, req.user.id),
      ),
    ),
  );
  gestor.post(
    "/previa",
    wrap(async (req, res) => {
      const r = await s.previa(emp(req), req.body, undefined, {
        detalhada: req.body.recorrencia?.automatico === true,
      });
      res.json({
        datas: r.datas,
        inicio: r.inicio,
        fim: r.fim,
        disponibilidade: r.disponibilidade,
        disponivel: r.disponivel,
        podeConfirmar: r.podeConfirmar,
        resumo: r.resumo,
        previaHash: r.previaHash,
      });
    }),
  );
  gestor.get(
    "/operacoes/:chave",
    wrap(async (req, res) => {
      const id = emp(req);
      await s.config(id);
      const chave = V.texto(req.params.chave, 100);
      if (!/^[a-z0-9_-]{8,100}$/i.test(chave))
        throw V.falha("Identificador inválido.");
      const c = await s.m.Contrato.findOne({
        where: { empresa_id: id, chave },
        attributes: ["id", "estado"],
      });
      if (!c) throw V.falha("Contratação ainda não confirmada.", 404);
      res.json({ id: c.id, estado: c.estado });
    }),
  );
  gestor.get(
    "/contratos",
    wrap(async (req, res) => res.json(await s.listar(emp(req), req.query))),
  );
  gestor.post(
    "/contratos",
    permissao("atendimento.contratos", "atendimento.vendas"),
    wrap(async (req, res) =>
      res.status(201).json(await s.contratar(emp(req), req.body, req.user.id)),
    ),
  );
  gestor.get(
    "/contratos/:id",
    wrap(async (req, res) =>
      res.json(await s.detalhe(emp(req), req.params.id)),
    ),
  );
  gestor.post(
    "/contratos/:id/renovar",
    permissao("atendimento.contratos", "atendimento.vendas"),
    wrap(async (req, res) => {
      const c = await s.proprio(s.m.Contrato, emp(req), req.params.id);
      res.status(201).json(
        await s.contratar(
          emp(req),
          {
            ...req.body,
            anteriorId: c.id,
            petId: c.pet_id,
            clienteId: c.cliente_id,
          },
          req.user.id,
        ),
      );
    }),
  );
  gestor.post(
    "/contratos/:id/receber",
    permissao("atendimento.vendas", "atendimento.caixa"),
    wrap(async (req, res) =>
      res.json(await s.receber(emp(req), req.params.id, req.body, req.user.id)),
    ),
  );
  gestor.post(
    "/contratos/:id/cancelar",
    permissao("atendimento.contratos", "atendimento.planos.gerenciar"),
    wrap(async (req, res) =>
      res.json(await s.cancelar(emp(req), req.params.id, req.user.id)),
    ),
  );
  gestor.post(
    "/consumos/:id/estornar",
    permissao("atendimento.planos.estornar"),
    wrap(async (req, res) =>
      res.json(
        await s.estornar(emp(req), req.params.id, req.body, req.user.id),
      ),
    ),
  );
  gestor.get(
    "/consumos",
    wrap(async (req, res) => {
      await s.config(emp(req));
      const contratos = await s.listar(emp(req), req.query);
      const consumos = await s.m.Consumo.findAll({
        where: {
          empresa_id: emp(req),
          contrato_id: { [Op.in]: contratos.map((x) => x.id) },
        },
        order: [["createdAt", "DESC"]],
        limit: 500,
        offset: V.inteiro(req.query.offset || 0, 0, 1000000),
      });
      res.json(
        consumos.map((r) => ({
          ...r.toJSON(),
          clienteNome: V.json(
            contratos.find((c) => c.id === r.contrato_id)?.dados,
          ).cliente,
          petNome: V.json(contratos.find((c) => c.id === r.contrato_id)?.dados)
            .pet,
          planoNome: V.json(
            contratos.find((c) => c.id === r.contrato_id)?.dados,
          ).nome,
          servicoNome:
            V.json(
              contratos.find((c) => c.id === r.contrato_id)?.dados,
            ).itens?.find((i) => i.servicoId === r.servico_id)?.nome ||
            r.servico_id,
        })),
      );
    }),
  );
  gestor.get(
    "/analise",
    wrap(async (req, res) =>
      res.json(await require("./analise")(s, emp(req), req.query)),
    ),
  );
  gestor.get(
    "/visao-geral",
    wrap(async (req, res) => {
      const id = emp(req),
        rows = await s.listar(id, req.query),
        hoje = V.hoje(s.agora()),
        mes = hoje.slice(0, 7),
        r = {
          ativos: 0,
          vendidosMes: 0,
          recebidoMes: 0,
          previstoRenovacoes: 0,
          proximos: 0,
          aguardando: 0,
          vencidos: 0,
          consumidos: 0,
          disponiveis: 0,
          taxaRenovacao: 0,
        };
      let base = 0,
        renovados = 0;
      for (const c of rows) {
        const emVigor =
          ["ativo", "renovado"].includes(c.estado) &&
          c.inicio <= hoje &&
          c.fim >= hoje &&
          (!V.json(c.dados).encerradoEm || hoje < V.json(c.dados).encerradoEm);
        if (emVigor) r.ativos++;
        if (V.hoje(new Date(c.createdAt)).startsWith(mes)) r.vendidosMes++;
        const venda = await s.proprio(s.ERP.Venda, id, c.venda_id);
        for (const p of V.json(venda.pagamentos, []))
          if (p.data && V.hoje(new Date(p.data)).startsWith(mes))
            r.recebidoMes += Number(p.valor) || 0;
        if (
          c.estado === "ativo" &&
          c.fim >= hoje &&
          c.fim <= V.somar(hoje, 7)
        ) {
          r.proximos++;
          if (V.json(c.dados).renovavel)
            r.previstoRenovacoes += Number(c.valor);
        }
        if (c.situacao === "aguardando_pagamento") r.aguardando++;
        if (c.situacao === "vencido") r.vencidos++;
        for (const x of V.json(c.dados).itens) {
          r.consumidos += x.consumida;
          if (emVigor) r.disponiveis += x.quantidade - x.consumida;
        }
        if (c.estado === "renovado" || c.fim < hoje) {
          base++;
          if (c.estado === "renovado") renovados++;
        }
      }
      r.recebidoMes = V.moeda(r.recebidoMes);
      r.previstoRenovacoes = V.moeda(r.previstoRenovacoes);
      r.taxaRenovacao = base ? Math.round((renovados / base) * 10000) / 100 : 0;
      res.json(r);
    }),
  );
  gestor.get(
    "/agendamentos/:id",
    wrap(async (req, res) => {
      const id = emp(req),
        cfg = await s.config(id, undefined, false);
      if (!cfg.registro?.liberado) return res.json({ liberado: false });
      const ag = await s.proprio(
        s.ERP.Agendamento,
        id,
        V.inteiro(req.params.id),
      );
      const link = await s.m.Vinculo.findOne({
        where: { empresa_id: id, agendamento_id: ag.id },
      });
      res.json({
        liberado: true,
        agendamento: ag,
        vinculo: link,
        contrato: link ? await s.detalhe(id, link.contrato_id) : null,
        atendimento: await s.m.Atendimento.findOne({
          where: { empresa_id: id, agendamento_id: ag.id },
        }),
        compativeis: link
          ? []
          : (await s.listar(id, { petId: ag.petId })).filter(
              (c) =>
                ["ativo", "renovado"].includes(c.estado) &&
                c.inicio <= V.hoje(new Date(ag.dataAgendamento)) &&
                c.fim >= V.hoje(new Date(ag.dataAgendamento)) &&
                (!V.json(c.dados).encerradoEm ||
                  V.hoje(new Date(ag.dataAgendamento)) <
                    V.json(c.dados).encerradoEm),
            ),
        checkin: cfg.checkin,
        checkout: cfg.checkout,
      });
    }),
  );
  gestor.post(
    "/agendamentos/:id/vincular",
    wrap(async (req, res) =>
      res.json(
        await s.ligar(
          emp(req),
          V.inteiro(req.params.id),
          req.body,
          req.user.id,
        ),
      ),
    ),
  );
  gestor.post(
    "/agendamentos/:id/checkin",
    wrap(async (req, res) =>
      res.json(
        await s.checkin(
          emp(req),
          V.inteiro(req.params.id),
          req.body,
          req.user.id,
        ),
      ),
    ),
  );
  gestor.post(
    "/agendamentos/:id/checkout",
    wrap(async (req, res) =>
      res.json(
        await s.checkout(
          emp(req),
          V.inteiro(req.params.id),
          req.body,
          req.user.id,
        ),
      ),
    ),
  );
  gestor.get(
    "/relatorios",
    wrap(async (req, res) => {
      await s.config(emp(req));
      const where = {
        empresa_id: emp(req),
        estado: { [Op.in]: ["concluido", "estornado"] },
      };
      if (req.query.clienteId)
        where.cliente_id = V.inteiro(req.query.clienteId);
      if (req.query.petId) where.pet_id = V.inteiro(req.query.petId);
      res.json(
        await s.m.Atendimento.findAll({
          where,
          order: [["saida", "DESC"]],
          limit: 100,
          offset: V.inteiro(req.query.offset || 0, 0, 1000000),
        }),
      );
    }),
  );
  gestor.get(
    "/relatorios/:id/html",
    wrap(async (req, res) => {
      await s.config(emp(req));
      const R = require("./relatorio");
      const { m } = await R.carregar(s, emp(req), req.params.id);
      res.set({
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": (req.query.download === "1" ? "attachment" : "inline") + '; filename="relatorio-atendimento.html"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
      }).send(R.html(m));
    }),
  );
  gestor.get(
    "/relatorios/:id/pdf",
    wrap(async (req, res) => {
      await s.config(emp(req));
      const r = await require("./pdf").documento(s, emp(req), req.params.id, {
        salvar: false,
      });
      res
        .set({
          "Content-Type": "application/pdf",
          "Content-Disposition": "inline; filename=relatorio-atendimento.pdf",
        })
        .send(r.bytes);
    }),
  );
  gestor.post(
    "/relatorios/:id/enviar",
    wrap(async (req, res) =>
      res.json(
        await s.solicitarRelatorio(
          emp(req),
          req.params.id,
          req.user.id,
          req.body.chave,
        ),
      ),
    ),
  );
  gestor.post(
    "/fotos",
    wrap(async (req, res) => {
      await s.config(emp(req));
      const bytes = require("../services/midias/validar").base64(
        req.body.imagem,
      );
      res.status(201).json(
        await s.midias.salvar(emp(req), bytes, "pacotes-fotos", {
          publico: false,
        }),
      );
    }),
  );
  gestor.get(
    "/envios",
    wrap(async (req, res) => {
      await s.config(emp(req));
      res.json(
        await s.m.Saida.findAll({
          where: { empresa_id: emp(req) },
          order: [["createdAt", "DESC"]],
          limit: 100,
        }),
      );
    }),
  );
  return { gestor, admin };
}
module.exports = { criar };
