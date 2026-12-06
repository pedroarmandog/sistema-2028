"use strict";
const { Op } = require("sequelize"),
  D = require("./marketingDatas");
function criar({ ERP, disparar, agora = () => new Date(), recorrencias, clinica } = {}) {
  async function sincronizarAgendamento(ag, emp) {
    if (Number(ag.empresa_id) !== Number(emp))
      throw Error("Agendamento de outra empresa.");
    const p = await ERP.Pet.findOne({
      where: {
        id: ag.petId,
        [Op.or]: [{ empresa_id: emp }, { empresa_id: null }],
      },
    });
    if (!p) return;
    const c = await ERP.Cliente.findOne({
      where: { id: p.cliente_id, empresa_id: emp, ativo: true },
    });
    if (!c?.telefone) return;
    // Replanejamento é identificado pelo instante/horário. Cancelar só pendências obsoletas.
    const marca = new Date(ag.dataAgendamento).toISOString() + ":" + ag.horario;
    const templates = await ERP.MensagemAutomatica.findAll({
      where: { empresaId: emp, tipo: "lembrete_agendamento" },
      attributes: ["id"],
    });
    if (!templates.length) return;
    await require("./clientePortal/agenda").serializar(
      ERP,
      emp,
      async (transaction) => {
        const rows = await ERP.EnvioAgendado.findAll({
          where: {
            empresaId: emp,
            mensagemAutomaticaId: { [Op.in]: templates.map((t) => t.id) },
            status: "pendente",
            contexto: { agendamentoId: Number(ag.id) },
          },
          transaction,
        });
        for (const e of rows) {
          const ctx = require("./marketingEnvios").json(e.contexto);
          if (
            ["cancelado", "concluido", "em_andamento", "pronto"].includes(
              ag.status,
            ) ||
            !ctx.agendamentoVersao ||
            ctx.agendamentoVersao !== marca
          )
            await e.update(
              {
                status: "cancelado",
                erroMensagem: "Agendamento cancelado, encerrado ou reagendado.",
              },
              { transaction },
            );
        }
      },
    );
    if (
      ["cancelado", "concluido", "em_andamento", "pronto"].includes(ag.status)
    )
      return;
    return disparar(
      "lembrete_agendamento",
      {
        nomeTutor: c.nome,
        nome_tutor: c.nome,
        nomePet: p.nome,
        nome_pet: p.nome,
        dataAgendamento: D.hoje(ag.dataAgendamento)
          .split("-")
          .reverse()
          .join("/"),
        horaAgendamento: ag.horario,
        servico: ag.servico || "",
      },
      c.telefone,
      new Date(ag.dataAgendamento),
      {
        agendamentoId: ag.id,
        petId: p.id,
        clienteId: c.id,
        agendamentoVersao: marca,
      },
      emp,
    );
  }
  async function executarCiclo() {
    if (recorrencias) await recorrencias();
    if (clinica) { try { await clinica(); } catch (e) { console.warn("[Marketing] Ciclo clínico não concluído:", e.message); } }
    const templates = await ERP.MensagemAutomatica.findAll({
      where: { tipo: "lembrete_agendamento", ativo: true },
      attributes: ["id", "empresaId", "configuracaoEnvio"],
    });
    for (const emp of [...new Set(templates.map((t) => t.empresaId))]) {
      const ts = templates.filter((t) => t.empresaId === emp),
        dias = [
          ...new Set(
            ts.flatMap((t) => {
              const c = require("./marketingEnvios").json(t.configuracaoEnvio);
              return (
                c.dias ||
                (c.tipo === "dias_antes" ? [Number(c.valor) || 1] : [0])
              )
                .map(Number)
                .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
            }),
          ),
        ];
      const rows = await ERP.Agendamento.findAll({
        where: {
          empresa_id: emp,
          status: {
            [Op.notIn]: ["cancelado", "concluido", "em_andamento", "pronto"],
          },
          dataAgendamento: {
            [Op.gte]: D.instante(D.hoje(agora()), "00:00"),
            [Op.lt]: D.instante(
              D.somar(D.hoje(agora()), Math.max(0, ...dias) + 1),
              "00:00",
            ),
          },
        },
        order: [["dataAgendamento", "ASC"]],
        limit: 500,
      });
      const candidatos = rows.filter((a) =>
        dias.includes(
          Math.round(
            (+new Date(D.hoje(a.dataAgendamento)) -
              +new Date(D.hoje(agora()))) /
              86400000,
          ),
        ),
      );
      if (!candidatos.length) continue;
      const envios = await ERP.EnvioAgendado.findAll({
        where: {
          empresaId: emp,
          mensagemAutomaticaId: { [Op.in]: ts.map((t) => t.id) },
          dataAgendada: {
            [Op.gte]: D.instante(D.hoje(agora()), "00:00"),
            [Op.lt]: D.instante(D.somar(D.hoje(agora()), 1), "00:00"),
          },
          status: { [Op.in]: ["pendente", "enviando", "enviado", "erro"] },
        },
        attributes: ["contexto"],
        limit: 5000,
      });
      const ja = new Set(
        envios.map((e) =>
          Number(require("./marketingEnvios").json(e.contexto).agendamentoId),
        ),
      );
      for (const a of candidatos)
        if (!ja.has(a.id)) await sincronizarAgendamento(a, emp);
    }
  }

  return { sincronizarAgendamento, executarCiclo };
}
let s;
const obter = () =>
  (s ??= criar({
    ERP: require("../models"),
    disparar: (...a) =>
      require("../controllers/marketingController").dispararMensagemAutomatica(
        ...a,
      ),
    clinica: () => require("../clinica2").executarAutomacoes(),
    recorrencias: () =>
      require("../controllers/produtoLembreteController").processarLembretes(),
  }));
module.exports = {
  criar,
  sincronizarAgendamento: (...a) => obter().sincronizarAgendamento(...a),
  executarCiclo: () => obter().executarCiclo(),
};
