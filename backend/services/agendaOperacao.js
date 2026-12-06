"use strict";
const { Op } = require("sequelize"),
  crypto = require("node:crypto");
const erro = (s, status = 409) => Object.assign(Error(s), { status });
const json = (x, padrao = {}) => {
  try {
    return typeof x === "string" ? JSON.parse(x) : x || padrao;
  } catch {
    return padrao;
  }
};
const ausente = (e) =>
  e.original?.code === "ER_NO_SUCH_TABLE" ||
  /no such table|doesn't exist/i.test(e.original?.message || e.message);
// Reutiliza o registro operacional e a auditoria já existentes em Planos e Pacotes.
async function registrar(
  ERP,
  ag,
  values,
  transaction,
  agora = () => new Date(),
) {
  if (
    !["checkin", "em_andamento", "pronto"].includes(values.status) ||
    values.status === ag.status
  )
    return;
  if (
    values.status === "em_andamento" &&
    ["cancelado", "concluido"].includes(ag.status)
  )
    throw erro("Atendimento encerrado. Não é possível iniciar.");
  const m = require("../planosPacotes/modelos").modelos(ERP.sequelize);
  try {
    const pet = await ERP.Pet.findOne({
      where: {
        id: ag.petId,
        [Op.or]: [{ empresa_id: ag.empresa_id }, { empresa_id: null }],
      },
      transaction,
    });
    const cli =
      pet &&
      (await ERP.Cliente.findOne({
        where: { id: pet.cliente_id, empresa_id: ag.empresa_id },
        transaction,
      }));
    if (
      !pet ||
      !cli ||
      (pet.empresa_id && Number(pet.empresa_id) !== Number(ag.empresa_id))
    )
      throw erro("Pet não encontrado nesta empresa.", 404);
    let a = await m.Atendimento.findOne({
      where: { empresa_id: ag.empresa_id, agendamento_id: ag.id },
      transaction,
    });
    if (!a)
      a = await m.Atendimento.create(
        {
          id: crypto.randomUUID(),
          empresa_id: ag.empresa_id,
          agendamento_id: ag.id,
          cliente_id: cli.id,
          pet_id: pet.id,
        },
        { transaction },
      );
    const quando = agora();
    if (values.status === "checkin" && !a.chegada)
      await a.update({ chegada: quando }, { transaction });
    if (values.status === "em_andamento" && !json(a.checkin).iniciadoEm)
      await a.update(
        { checkin: { ...json(a.checkin), iniciadoEm: quando.toISOString() } },
        { transaction },
      );
    if (values.status === "pronto" && !json(a.checkin).prontoEm)
      await a.update({ checkin: { ...json(a.checkin), prontoEm: quando.toISOString() } }, { transaction });
    await m.Evento.create(
      {
        id: crypto.randomUUID(),
        empresa_id: ag.empresa_id,
        acao: { checkin: "chegada_agenda", em_andamento: "inicio_agenda", pronto: "pronto_agenda" }[values.status],
        referencia: a.id,
        dados: { agendamento_id: ag.id, instante: quando.toISOString() },
      },
      { transaction },
    );
    // Só a trilha operacional faz parte da transação principal. A preparação/envio
    // de mensagens acontece após o commit, sem depender da fila da operação.
    transaction.afterCommit(() => {
      setImmediate(() => {
        try {
          require("../relacionamento").obter()?.acordar?.(ag.empresa_id);
        } catch (e) {
          console.warn(
            "[Relacionamento] Evento operacional preservado:",
            e.name,
          );
        }
      });
    });
  } catch (e) {
    if (!ausente(e)) throw e;
    if (values.status === "em_andamento")
      throw erro("Prepare a etapa Iniciar com preparar-atendimento.js.", 503);
    // A chegada legada segue disponível em instalações anteriores à preparação.
  }
}
async function anexar(ERP, empresa, rows) {
  const ids = rows.map((a) => Number(a.id)).filter(Number.isSafeInteger);
  if (!ids.length) return rows;
  const m = require("../planosPacotes/modelos").modelos(ERP.sequelize);
  let vinculos = [],
    atendimentos = [];
  try {
    vinculos = await m.Vinculo.findAll({
      where: { empresa_id: empresa, agendamento_id: { [Op.in]: ids } },
      raw: true,
    });
  } catch (e) {
    if (!ausente(e)) throw e;
  }
  try {
    atendimentos = await m.Atendimento.findAll({
      where: { empresa_id: empresa, agendamento_id: { [Op.in]: ids } },
      raw: true,
    });
  } catch (e) {
    if (!ausente(e)) throw e;
  }
  const vs = new Map(vinculos.map((v) => [Number(v.agendamento_id), v])),
    ats = new Map(atendimentos.map((a) => [Number(a.agendamento_id), a]));
  for (const row of rows) {
    const v = vs.get(Number(row.id)),
      a = ats.get(Number(row.id));
    row.planoVinculado = !!v;
    row.pacoteContratoId = v?.contrato_id || null;
    row.iniciadoEm = json(a?.checkin).iniciadoEm || null;
    row.chegadaEm = a?.chegada || null;
  }
  return rows;
}
module.exports = { registrar, anexar };
