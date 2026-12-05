"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao"),
  CS = require("../connect/seguranca");
const ACOES = [
  "consultar",
  "segmentar",
  "criar",
  "aprovar",
  "executar",
  "exportar",
];
const CAPACIDADES = ["automacoes", "segmentacao", "campanhas", "mcp"];
const ESCOPOS = {
  marketing_segmentar: "segmentar",
  marketing_criar: "criar",
  marketing_executar: "executar",
};
function criar({
  ERP,
  pacotes = () => require("../planosPacotes").obter(),
  agora = () => new Date(),
  verificarComunicacao,
  verificarOAuth,
  bloqueada = async () => false,
  midias,
} = {}) {
  const db = ERP.sequelize,
    m = require("./modelos").modelos(db);
  const s = {
    ERP,
    db,
    m,
    pacotes,
    agora,
    bloqueada,
    verificarOAuth,
    midias: midias || null,
  };
  const trans = (emp, fn) =>
    require("../services/clientePortal/agenda").serializar(ERP, emp, fn);
  let preparado = false;
  async function pronto() {
    if (preparado) return;
    for (const M of Object.values(m)) {
      let cols;
      try {
        cols = await db.getQueryInterface().describeTable(M.getTableName());
      } catch {
        throw V.erro(
          "Prepare as automações com preparar-relacionamento.js.",
          503,
        );
      }
      if (Object.keys(M.rawAttributes).some((k) => !Object.hasOwn(cols, k)))
        throw V.erro("Estrutura de relacionamento incompatível.", 503);
    }
    preparado = true;
  }
  async function config(emp, t) {
    await pronto();
    return m.Config.findByPk(emp, { transaction: t });
  }
  async function usuario(emp, id, t) {
    const u = await ERP.Usuario.findByPk(id, { transaction: t });
    if (
      !u?.ativo ||
      !CS.membros(u).includes(Number(emp)) ||
      (await bloqueada(emp))
    )
      throw V.erro("Usuário/empresa sem acesso.", 403);
    return u;
  }
  async function permitir(ctx, acao, cap = "campanhas", t) {
    const c = await config(ctx.empresa, t);
    await usuario(ctx.empresa, ctx.usuario, t);
    const d = V.json(c?.dados);
    if (!c?.ativo || !d[cap])
      throw V.erro("Capacidade não habilitada para esta empresa.", 403);
    if (
      !ACOES.includes(acao) ||
      !d.permissoes?.[String(ctx.usuario)]?.includes(acao)
    )
      throw V.erro("Permissão individual necessária: " + acao, 403);
    if (ctx.mcp) {
      if (!d.mcp) throw V.erro("Ações MCP desabilitadas.", 403);
      const scope = Object.keys(ESCOPOS).find((k) => ESCOPOS[k] === acao);
      if (scope && !ctx.scopes?.includes(scope))
        throw V.erro("Nova autorização OAuth necessária para esta ação.", 403);
      if (acao === "aprovar")
        throw V.erro("Aprovação disponível somente no PetHub.", 403);
    }
    return c;
  }
  async function escopos(emp, uid) {
    try {
      const c = await config(emp),
        d = V.json(c?.dados);
      await usuario(emp, uid);
      if (!c?.ativo || !d.mcp || !d.segmentacao) return [];
      return Object.keys(ESCOPOS).filter(
        (k) =>
          d.permissoes?.[uid]?.includes(ESCOPOS[k]) &&
          (ESCOPOS[k] === "segmentar" || d.campanhas),
      );
    } catch {
      return [];
    }
  }
  async function auditar(ctx, acao, referencia, dados = {}, t) {
    return m.Auditoria.create(
      {
        empresa_id: ctx.empresa,
        usuario_id: ctx.usuario || null,
        acao,
        referencia,
        dados,
      },
      { transaction: t },
    );
  }
  async function elegibilidade(emp, cliente) {
    if (!cliente?.ativo)
      return { permitido: false, motivo: "Cliente inativo." };
    const numero = V.telefone(cliente.telefone);
    if (!numero) return { permitido: false, motivo: "Telefone inválido." };
    try {
      const verificar =
        verificarComunicacao ||
        require("../services/clienteComunicacao").verificar;
      const r = await verificar(String(emp), numero);
      return {
        permitido: r?.permitido === true,
        motivo:
          r?.motivo ||
          r?.erro ||
          (!r?.permitido ? "Comunicação bloqueada." : null),
      };
    } catch {
      return {
        permitido: false,
        motivo: "Verificação de comunicação indisponível; envio bloqueado.",
      };
    }
  }
  async function salvarConfig(emp, b, ator) {
    V.chaves(b, ["ativo", ...CAPACIDADES, "permissoes"]);
    if (
      typeof b.ativo !== "boolean" ||
      CAPACIDADES.some((k) => typeof b[k] !== "boolean") ||
      !b.permissoes ||
      typeof b.permissoes !== "object" ||
      Array.isArray(b.permissoes)
    )
      throw V.erro("Configuração inválida.");
    const permissoes = {};
    for (const [id, acoes] of Object.entries(b.permissoes)) {
      await usuario(emp, V.inteiro(id));
      if (!Array.isArray(acoes) || acoes.some((a) => !ACOES.includes(a)))
        throw V.erro("Permissões inválidas.");
      permissoes[id] = [...new Set(acoes)];
    }
    return trans(emp, async (t) => {
      await pronto();
      const [c] = await m.Config.findOrCreate({
        where: { empresa_id: emp },
        defaults: { ativo: false, dados: {} },
        transaction: t,
      });
      await c.update(
        {
          ativo: b.ativo,
          dados: {
            ...V.json(c.dados),
            ...Object.fromEntries(CAPACIDADES.map((k) => [k, b[k]])),
            permissoes,
            automacoes_desde:
              V.json(c.dados).automacoes_desde || agora().toISOString(),
          },
        },
        { transaction: t },
      );
      await auditar(
        { empresa: emp, usuario: ator },
        "configuracao",
        String(emp),
        { ativo: b.ativo },
        t,
      );
      return c;
    });
  }
  async function segmentar(ctx, b) {
    await permitir(ctx, "segmentar", "segmentacao");
    V.chaves(b, ["nome", "filtros"]);
    const nome = V.texto(b.nome, 160),
      result = await require("./segmentacao").executar(
        s,
        ctx.empresa,
        b.filtros,
      );
    const row = await m.Segmentacao.create({
      empresa_id: ctx.empresa,
      usuario_id: ctx.usuario,
      nome,
      filtros: b.filtros,
      dados: {
        cliente_ids: result.registros.map((r) => r.cliente_id),
        calculada_em: agora().toISOString(),
        avisos: result.avisos,
      },
    });
    await auditar(ctx, "segmentacao", row.id, {
      quantidade: result.quantidade,
    });
    return { id: row.id, ...result };
  }
  async function propria(M, emp, id, t) {
    const r = await M.findOne({
      where: { id, empresa_id: emp },
      transaction: t,
    });
    if (!r) throw V.erro("Registro não encontrado.", 404);
    return r;
  }
  async function atualizarSegmentacao(ctx, id) {
    await permitir(ctx, "segmentar", "segmentacao");
    const row = await propria(m.Segmentacao, ctx.empresa, id);
    const r = await require("./segmentacao").executar(
      s,
      ctx.empresa,
      V.json(row.filtros),
    );
    await row.update({
      dados: {
        cliente_ids: r.registros.map((x) => x.cliente_id),
        calculada_em: agora().toISOString(),
        avisos: r.avisos,
      },
    });
    return { id, ...r };
  }
  Object.assign(s, {
    trans,
    pronto,
    config,
    usuario,
    permitir,
    escopos,
    auditar,
    elegibilidade,
    salvarConfig,
    segmentar,
    atualizarSegmentacao,
    propria,
  });
  s.campanhas = require("./campanhas").criar(s);
  s.automacoes = require("./automacoes").criar(s);
  return s;
}
module.exports = { criar, ACOES, CAPACIDADES, ESCOPOS };
