"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
async function consultar(s, emp, id, { clienteId, transaction } = {}) {
  const p = s.pacotes();
  if (!p || !(await p.disponivel()))
    throw V.erro("Planos e Pacotes indisponível.", 503);
  await p.config(emp, transaction);
  const o = { transaction, logging: false },
    c = await p.m.Contrato.findOne({
      where: {
        id,
        empresa_id: emp,
        ...(clienteId ? { cliente_id: clienteId } : {}),
      },
      ...o,
    });
  if (!c) throw V.erro("Contrato não encontrado.", 404);
  const [cli, pet, empresa, consumos, vinculos, renovado] = await Promise.all([
    s.ERP.Cliente.findOne({
      where: { id: c.cliente_id, empresa_id: emp },
      attributes: ["id", "nome"],
      ...o,
    }),
    s.ERP.Pet.findOne({
      where: {
        id: c.pet_id,
        cliente_id: c.cliente_id,
        [Op.or]: [{ empresa_id: emp }, { empresa_id: null }],
      },
      attributes: ["id", "nome"],
      ...o,
    }),
    s.ERP.Empresa.findByPk(emp, { attributes: ["id", "nome"], ...o }),
    p.m.Consumo.findAll({
      where: { empresa_id: emp, contrato_id: c.id, estornado: false },
      order: [["createdAt", "ASC"]],
      ...o,
    }),
    p.m.Vinculo.findAll({
      where: { empresa_id: emp, contrato_id: c.id },
      ...o,
    }),
    p.m.Contrato.findOne({
      where: { empresa_id: emp, anterior_id: c.id },
      attributes: ["id", "inicio"],
      ...o,
    }),
  ]);
  if (!cli || !pet || !empresa)
    throw V.erro("Vínculos do contrato precisam de revisão.", 409);
  const agids = [
    ...new Set([
      ...vinculos.map((v) => v.agendamento_id),
      ...consumos.map((v) => v.agendamento_id),
    ]),
  ];
  if (agids.length > 3000)
    throw V.erro(
      "Histórico excede limite de segurança; revise o contrato.",
      422,
    );
  const ags = agids.length
      ? await s.ERP.Agendamento.findAll({
          where: { empresa_id: emp, id: { [Op.in]: agids }, petId: c.pet_id },
          attributes: ["id", "dataAgendamento", "horario", "status", "servico"],
          ...o,
        })
      : [],
    map = new Map(ags.map((a) => [a.id, a]));
  const snapshot = V.json(c.dados),
    itens = (snapshot.itens || []).map((i) => {
      const usados = consumos
        .filter((x) => String(x.servico_id) === String(i.servicoId))
        .reduce((n, x) => n + x.quantidade, 0);
      if (usados !== Number(i.consumida || 0))
        throw V.erro(
          "Saldo e histórico de consumo divergentes. Solicite revisão antes de notificar.",
          409,
        );
      return {
        servico_id: i.servicoId,
        nome: i.nome || i.descricao || "Serviço",
        total: Number(i.quantidade),
        utilizados: usados,
        restantes: Number(i.quantidade) - usados,
      };
    });
  const historico = consumos.map((x) => ({
    id: x.id,
    agendamento_id: x.agendamento_id,
    servico_id: x.servico_id,
    quantidade: x.quantidade,
    data: map.get(x.agendamento_id)
      ? V.hoje(new Date(map.get(x.agendamento_id).dataAgendamento))
      : null,
    consumido_em: x.createdAt,
  }));
  const futuros = ags
    .filter(
      (a) =>
        !["cancelado", "concluido"].includes(a.status) &&
        new Date(
          String(V.hoje(new Date(a.dataAgendamento))) +
            "T" +
            String(a.horario || "00:00").slice(0, 5) +
            ":00-03:00",
        ) >= s.agora(),
    )
    .sort(
      (a, b) =>
        +new Date(a.dataAgendamento) - +new Date(b.dataAgendamento) ||
        String(a.horario).localeCompare(String(b.horario)),
    )
    .map((a) => ({
      id: a.id,
      data: V.hoje(new Date(a.dataAgendamento)),
      hora: a.horario,
      estado: a.status,
    }));
  const venda =
    c.venda_id && s.ERP.Venda
      ? await s.ERP.Venda.findOne({
          where: { id: c.venda_id, empresa_id: emp },
          ...o,
        })
      : null;
  return {
    contrato_id: c.id,
    cliente: { id: cli.id, nome: cli.nome },
    pet: { id: pet.id, nome: pet.nome },
    empresa: { id: empresa.id, nome: empresa.nome },
    plano: snapshot.nome || "Plano",
    inicio: c.inicio,
    validade: c.fim,
    estado: c.estado,
    valor: Number(c.valor),
    situacao_pagamento: venda?.status || "Não informado",
    servicos: itens,
    total_servicos: itens.reduce((n, i) => n + i.total, 0),
    utilizados: itens.reduce((n, i) => n + i.utilizados, 0),
    restantes: itens.reduce((n, i) => n + i.restantes, 0),
    historico,
    agendados: futuros,
    proximo_agendamento: futuros[0] || null,
    renovacao: renovado
      ? { contrato_id: renovado.id, data: renovado.inicio }
      : null,
    renovacao_prevista:
      snapshot.renovavel && c.estado === "ativo"
        ? snapshot.proximaRenovacao || c.fim
        : null,
    limitacoes: [],
  };
}
function variaveis(x) {
  const banhos = x.servicos.filter((i) => /banho/i.test(i.nome)),
    total = banhos.reduce((n, i) => n + i.total, 0),
    usados = banhos.reduce((n, i) => n + i.utilizados, 0);
  const fmt = (d) =>
    d ? String(d).slice(0, 10).split("-").reverse().join("/") : "Não informado";
  return {
    nome_tutor: x.cliente.nome,
    nome_cliente: x.cliente.nome,
    nome_pet: x.pet.nome,
    nome_empresa: x.empresa.nome,
    nome_plano: x.plano,
    situacao_pagamento: x.situacao_pagamento || "Não informado",
    total_banhos: total,
    banhos_utilizados: usados,
    banhos_restantes: total - usados,
    historico_banhos:
      x.historico
        .map(
          (h) =>
            "✅ " +
            fmt(h.data) +
            " — " +
            (x.servicos.find(
              (i) => String(i.servico_id) === String(h.servico_id),
            )?.nome || "Serviço") +
            " × " +
            h.quantidade,
        )
        .join("\n") || "Nenhum serviço utilizado.",
    proximos_banhos:
      x.agendados
        .map((a) => "📅 " + fmt(a.data) + " às " + a.hora)
        .join("\n") || "Nenhum atendimento futuro agendado.",
    proximo_agendamento: x.proximo_agendamento
      ? fmt(x.proximo_agendamento.data) + " às " + x.proximo_agendamento.hora
      : "Ainda não agendado",
    validade_plano: fmt(x.validade),
    data_renovacao: x.renovacao_prevista
      ? fmt(x.renovacao_prevista)
      : "Sem previsão confirmada",
    valor_plano: x.valor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    }),
    situacao_plano: x.estado,
    servico_realizado: x.historico.at(-1)
      ? x.servicos.find(
          (i) => String(i.servico_id) === String(x.historico.at(-1).servico_id),
        )?.nome || "Serviço"
      : "",
    resumo_servicos: x.servicos
      .map(
        (i) =>
          `${i.nome}: ${i.utilizados} de ${i.total}; restam ${i.restantes}`,
      )
      .join("\n"),
  };
}
const padrao =
  "Olá, {nome_tutor}! 🐾\n\nConfira o extrato do pacote {nome_plano} de {nome_pet}:\n\n{resumo_servicos}\n\n{historico_banhos}\n\n{proximos_banhos}\n\nPróximo atendimento: {proximo_agendamento}\nValidade: {validade_plano}\nSituação: {situacao_plano}\n\nObrigado pela confiança! 🧡\n{nome_empresa}";
module.exports = { consultar, variaveis, padrao };
