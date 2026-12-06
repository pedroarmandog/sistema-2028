"use strict";
const { Op } = require("sequelize"),
  D = require("./marketingDatas"),
  crypto = require("node:crypto");
const json = (x) => {
  try {
    return typeof x === "string" ? JSON.parse(x) : x || {};
  } catch {
    return {};
  }
};
function identidade(tipo, ctx, data) {
  if (ctx.clinicaRegistroId) return `clinica:${ctx.clinicaRegistroId}:${tipo}:${ctx.cicloData || D.hoje(data)}`;
  if (ctx.agendamentoId)
    return `agenda:${tipo}:${Number(ctx.agendamentoId)}:${ctx.disparoData || D.hoje(data)}`;
  if (ctx.lembreteId && ctx.cicloData)
    return `produto:${Number(ctx.lembreteId)}:${ctx.cicloData}`;
  if (ctx.clienteId && tipo === "boas_vindas")
    return `cliente:${Number(ctx.clienteId)}:${tipo}`;
  return null;
}
async function agendar(ERP, p, { transaction } = {}) {
  const emp = Number(p.empresaId);
  if (!Number.isSafeInteger(emp) || emp < 1)
    throw Error("Empresa obrigatória.");
  const ctx = json(p.contexto),
    tipo = ctx.tipoMensagem || String(p.mensagemAutomaticaId || ""),
    numero = String(p.telefone || "").replace(/\D/g, ""),
    data = p.dataAgendada || new Date(),
    key = identidade(tipo, ctx, data);
  if (!numero) throw Error("Telefone obrigatório.");
  const work = async (t) => {
    await require("./multiempresa/vinculosMensagem").validar(ERP, emp, ctx);
    const where = {
      empresaId: emp,
      telefoneDestino: numero,
      status: { [Op.in]: ["pendente", "enviando", "enviado", "erro"] },
    };
    if (ctx.clinicaRegistroId) where.contexto = { chaveLogica: key };
    else if (ctx.agendamentoId)
      where.contexto = { agendamentoId: Number(ctx.agendamentoId) };
    else if (ctx.lembreteId)
      where.contexto = { lembreteId: Number(ctx.lembreteId) };
    else where.mensagemAutomaticaId = p.mensagemAutomaticaId;
    if (key) {
      const anteriores = await ERP.EnvioAgendado.findAll({
        where,
        order: [["id", "DESC"]],
        limit: 500,
        transaction: t,
      });
      for (const e of anteriores) {
        const c = json(e.contexto),
          outroTipo = c.tipoMensagem || String(e.mensagemAutomaticaId || "");
        if (
          c.chaveLogica === key ||
          identidade(outroTipo, c, e.dataAgendada) === key
        )
          return e;
      }
    }
    return ERP.EnvioAgendado.create(
      {
        empresaId: emp,
        mensagemAutomaticaId: p.mensagemAutomaticaId,
        telefoneDestino: numero,
        conteudoFinal: p.conteudoFinal,
        imagemPath: p.imagemPath || null,
        status: "pendente",
        dataAgendada: data,
        contexto: {
          ...ctx,
          ...(key ? { chaveLogica: key } : {}),
          envioProtegido: !!key,
        },
      },
      { transaction: t },
    );
  };
  return transaction
    ? work(transaction)
    : require("./clientePortal/agenda").serializar(ERP, emp, work);
}
module.exports = { agendar, identidade, json };
async function reservar(ERP, e) {
  return require("./clientePortal/agenda").serializar(
    ERP,
    e.empresaId,
    async (transaction) => {
      const atual = await ERP.EnvioAgendado.findOne({
        where: { id: e.id, empresaId: e.empresaId },
        transaction,
      });
      if (!atual || atual.status !== "pendente") return false;
      const ctx = json(atual.contexto),
        tpl = await ERP.MensagemAutomatica.findOne({
          where: { id: atual.mensagemAutomaticaId, empresaId: atual.empresaId },
          transaction,
        });
      if (!tpl?.ativo) {
        await atual.update(
          { status: "cancelado", erroMensagem: "Automação desativada." },
          { transaction },
        );
        return false;
      }
      const key = identidade(tpl.tipo, ctx, atual.dataAgendada);
      if (key) {
        const templates = await ERP.MensagemAutomatica.findAll({
          where: { empresaId: e.empresaId, tipo: tpl.tipo },
          attributes: ["id"],
          transaction,
        });
        const where = {
          empresaId: e.empresaId,
          mensagemAutomaticaId: { [Op.in]: templates.map((x) => x.id) },
          telefoneDestino: e.telefoneDestino,
          status: { [Op.in]: ["pendente", "enviando", "enviado", "erro"] },
          contexto: ctx.clinicaRegistroId ? { chaveLogica: key } : ctx.agendamentoId
            ? { agendamentoId: Number(ctx.agendamentoId) }
            : { lembreteId: Number(ctx.lembreteId) },
        };
        const rows = await ERP.EnvioAgendado.findAll({
          where,
          order: [["id", "ASC"]],
          limit: 500,
          transaction,
        });
        const iguais = rows.filter(
          (x) => identidade(tpl.tipo, json(x.contexto), x.dataAgendada) === key,
        );
        const outro = iguais.find(
          (x) => x.id !== e.id && x.status !== "pendente",
        );
        const vencedor = outro || iguais[0];
        if (vencedor && vencedor.id !== e.id) {
          await atual.update(
            {
              status: "cancelado",
              erroMensagem:
                "Lembrete duplicado; envio original #" + vencedor.id,
            },
            { transaction },
          );
          return false;
        }
      }
      await atual.update(
        { status: "enviando", tentativas: atual.tentativas + 1 },
        { transaction },
      );
      Object.assign(e, { status: atual.status, tentativas: atual.tentativas });
      return true;
    },
  );
}
module.exports.reservar = reservar;
async function validarAutomatico(ERP, e) {
  const ctx = json(e.contexto),
    emp = Number(e.empresaId);
  const m = await ERP.MensagemAutomatica.findOne({
    where: { id: e.mensagemAutomaticaId, empresaId: emp, ativo: true },
  });
  if (!m) return false;
  if (ctx.clinicaRegistroId) return require("../clinica2").validarEnvio(e);
  if (ctx.agendamentoId) {
    const ag = await ERP.Agendamento.findOne({
      where: { id: Number(ctx.agendamentoId), empresa_id: emp },
    });
    if (
      !ag ||
      ag.status === "cancelado" ||
      (m.tipo === "lembrete_agendamento" &&
        ["concluido", "em_andamento", "pronto"].includes(ag.status))
    )
      return false;
    if (
      ctx.agendamentoVersao &&
      ctx.agendamentoVersao !==
        new Date(ag.dataAgendamento).toISOString() + ":" + ag.horario
    )
      return false;
  }
  if (ctx.lembreteId) {
    const l = await ERP.ProdutoLembreteRecorrente.findOne({
      where: {
        id: ctx.lembreteId,
        empresa_id: emp,
        ativo: true,
        status: "ativo",
      },
    });
    if (!l) return false;
    const c = await ERP.Cliente.findOne({
      where: { id: l.cliente_id, empresa_id: emp, ativo: true },
    });
    if (!c) return false;
  }
  return true;
}
async function recuperarAutomaticos(ERP, antes, empresa) {
  const rows = await ERP.EnvioAgendado.findAll({
    where: {
      status: "enviando",
      updatedAt: { [Op.lt]: antes },
      ...(empresa ? { empresaId: empresa } : {}),
    },
    limit: 500,
  });
  for (const e of rows) {
    const c = json(e.contexto);
    if (c.agendamentoId || c.lembreteId)
      await e.update({
        status: "erro",
        erroMensagem:
          "Resultado incerto após interrupção; reenvio automático bloqueado para evitar duplicidade.",
      });
  }
}
module.exports.validarAutomatico = validarAutomatico;
module.exports.recuperarAutomaticos = recuperarAutomaticos;
