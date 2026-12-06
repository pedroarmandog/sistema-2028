"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
function instalar(s) {
  const { ERP, m, S } = s;
  s.pacientes = async (ctx, q = {}) => {
    await S.permitir(ctx);
    const p = V.pagina(q),
      db = ERP.sequelize,
      g = db.getQueryInterface().queryGenerator,
      table = g.quoteTable(ERP.Cliente.getTableName()),
      alias = g.quoteIdentifier(ERP.Pet.name),
      w = {
        [Op.and]: [
          { [Op.or]: [{ empresa_id: ctx.empresaId }, { empresa_id: null }] },
          db.literal(
            `EXISTS (SELECT 1 FROM ${table} AS cl WHERE cl.id=${alias}.cliente_id AND cl.empresa_id=${db.escape(ctx.empresaId)})`,
          ),
        ],
      };
    if (q.q) {
      const term = V.texto(q.q, 100, true),
        like = "%" + term + "%";
      w[Op.and].push({
        [Op.or]: [
          { nome: { [Op.like]: like } },
          ...(Number.isSafeInteger(Number(term)) ? [{ id: Number(term) }] : []),
          ...(ERP.Pet.rawAttributes.microchip
            ? [{ microchip: { [Op.like]: like } }]
            : []),
          db.literal(
            `EXISTS (SELECT 1 FROM ${table} AS cl WHERE cl.id=${alias}.cliente_id AND cl.empresa_id=${db.escape(ctx.empresaId)} AND (cl.nome LIKE ${db.escape(like)} OR cl.telefone LIKE ${db.escape(like)}))`,
          ),
        ],
      });
    }
    if (q.especie) w.especie = V.texto(q.especie, 100);
    if (q.raca) w.raca = V.texto(q.raca, 100);
    if (q.profissionalId || q.inicio || q.fim) {
      const clauses = [
        `ci.empresa_id=${db.escape(ctx.empresaId)}`,
        `ci.pet_id=${alias}.id`,
      ];
      if (q.profissionalId)
        clauses.push(
          `ci.profissional_id=${db.escape(V.inteiro(q.profissionalId))}`,
        );
      if (q.inicio)
        clauses.push(
          `ci.data>=${db.escape(V.instante(V.data(q.inicio), "00:00"))}`,
        );
      if (q.fim)
        clauses.push(
          `ci.data<${db.escape(new Date(+V.instante(V.data(q.fim), "00:00") + 86400000))}`,
        );
      w[Op.and].push(
        db.literal(
          `EXISTS (SELECT 1 FROM ${g.quoteTable(m.Indice.getTableName())} ci WHERE ${clauses.join(" AND ")})`,
        ),
      );
    }
    const result = await ERP.Pet.findAndCountAll({
      where: w,
      order: [
        ["nome", q.ordem === "desc" ? "DESC" : "ASC"],
        ["id", "ASC"],
      ],
      limit: p.limit,
      offset: p.offset,
    });
    const clients = await ERP.Cliente.findAll({
      where: {
        empresa_id: ctx.empresaId,
        id: { [Op.in]: result.rows.map((x) => x.cliente_id) },
      },
    });
    const map = new Map(clients.map((x) => [x.id, x])),
      ids = result.rows.map((x) => x.id);
    const [ultimos, retornos, perfis] = await Promise.all([
      m.Indice.findAll({
        where: { empresa_id: ctx.empresaId, pet_id: { [Op.in]: ids } },
        attributes: ["pet_id", [db.fn("MAX", db.col("data")), "ultimaData"]],
        group: ["pet_id"],
        raw: true,
      }),
      m.Indice.findAll({
        where: {
          empresa_id: ctx.empresaId,
          pet_id: { [Op.in]: ids },
          tipo: "retorno",
          estado: { [Op.in]: ["pendente", "agendado"] },
        },
        attributes: [
          "pet_id",
          [db.fn("MIN", db.col("proxima_data")), "proximaData"],
        ],
        group: ["pet_id"],
        raw: true,
      }),
      m.Cadastro.findAll({
        where: {
          empresa_id: ctx.empresaId,
          tipo: "perfil",
          chave: { [Op.in]: ids.map(String) },
        },
      }),
    ]);
    const um = new Map(ultimos.map((x) => [x.pet_id, x.ultimaData])),
      rm = new Map(retornos.map((x) => [x.pet_id, x.proximaData])),
      pm = new Map(perfis.map((x) => [x.chave, V.json(x.dados)]));
    return {
      total: result.count,
      pagina: p.pagina,
      linhas: result.rows.map((x) => ({
        pet: x,
        ultimoRegistro: um.get(x.id) || null,
        proximoRetorno: rm.get(x.id) || null,
        alertas: {
          alergiasEstado:
            pm.get(String(x.id))?.alergiasEstado || "desconhecida",
          alergias: pm.get(String(x.id))?.alergias || x.alergias || "",
          condicoes: pm.get(String(x.id))?.condicoes || "",
        },
        cliente: {
          id: map.get(x.cliente_id)?.id,
          nome: map.get(x.cliente_id)?.nome,
          telefone: map.get(x.cliente_id)?.telefone,
        },
      })),
    };
  };
  s.paciente = async (ctx, id) => {
    await S.permitir(ctx);
    const p = await S.paciente(ctx.empresaId, id),
      perfil = await m.Cadastro.findOne({
        where: { empresa_id: ctx.empresaId, tipo: "perfil", chave: String(id) },
      });
    const registros = await s.listarRegistros(ctx, { petId: id, limite: 25 });
    const planos =
      ERP.sequelize.models.PacoteContrato ||
      ERP.sequelize.models.PacotesContrato ||
      Object.values(ERP.sequelize.models).find(
        (x) => x.getTableName() === "pacotes_contratos",
      );
    let contratos = [];
    if (planos)
      contratos = await planos.findAll({
        where: {
          empresa_id: ctx.empresaId,
          pet_id: id,
          estado: { [Op.in]: ["ativo", "renovado"] },
        },
        limit: 10,
      });
    const ags = await ERP.Agendamento.findAll({
      where: {
        empresa_id: ctx.empresaId,
        petId: id,
        status: { [Op.notIn]: ["cancelado", "concluido"] },
        dataAgendamento: { [Op.gte]: s.agora() },
      },
      order: [["dataAgendamento", "ASC"]],
      limit: 5,
    });
    return {
      ...p,
      perfil: V.json(perfil?.dados),
      perfilCadastro: perfil ? { id: perfil.id, versao: perfil.versao } : null,
      alergiasEstado:
        V.json(perfil?.dados).alergiasEstado ||
        (String(p.pet.alergias || "").trim() ? "registrada" : "desconhecida"),
      registros,
      proximos: ags,
      contratos,
    };
  };
  s.central = async (ctx, q = {}) => {
    await S.permitir(ctx);
    const inicio = V.data(q.inicio || V.hoje(s.agora())),
      fim = V.data(q.fim || inicio);
    if (fim < inicio || new Date(fim) - new Date(inicio) > 366 * 86400000)
      throw V.falha("Escolha um período de até um ano.");
    const w = {
      empresa_id: ctx.empresaId,
      dataAgendamento: {
        [Op.gte]: V.instante(inicio, "00:00"),
        [Op.lt]: new Date(+V.instante(fim, "00:00") + 86400000),
      },
    };
    const db = ERP.sequelize,
      g = db.getQueryInterface().queryGenerator;
    w[Op.and] = db.literal(
      `EXISTS (SELECT 1 FROM ${g.quoteTable(m.Controle.getTableName())} cc WHERE cc.empresa_id=${db.escape(ctx.empresaId)} AND cc.agendamento_id=${g.quoteIdentifier(ERP.Agendamento.name)}.id)`,
    );
    if (q.profissional) w.profissional = V.texto(q.profissional, 160);
    const agendaWhere = { ...w };
    const states = {
      aguardando: ["agendado", "checkin"],
      andamento: ["em_andamento"],
      finalizados: ["concluido"],
    };
    if (states[q.situacao])
      agendaWhere.status = { [Op.in]: states[q.situacao] };
    const agenda = await ERP.Agendamento.findAll({
      where: agendaWhere,
      order: [
        ["dataAgendamento", "ASC"],
        ["horario", "ASC"],
      ],
      limit: 100,
    });
    const counts = await ERP.Agendamento.findAll({
      where: w,
      attributes: [
        "status",
        [ERP.sequelize.fn("COUNT", ERP.sequelize.col("id")), "total"],
      ],
      group: ["status"],
      raw: true,
    });
    const cs = new Map(counts.map((x) => [x.status, Number(x.total)]));
    const hoje = V.hoje(s.agora()),
      em30 = new Date(+s.agora() + 30 * 86400000).toISOString().slice(0, 10);
    const countsBy = (tipo, cond) =>
      m.Indice.count({ where: { empresa_id: ctx.empresaId, tipo, ...cond } });
    const pets = await ERP.Pet.findAll({
      where: {
        id: { [Op.in]: agenda.map((a) => a.petId) },
        [Op.or]: [{ empresa_id: ctx.empresaId }, { empresa_id: null }],
      },
      attributes: ["id", "nome", "cliente_id"],
    });
    const clients = await ERP.Cliente.findAll({
      where: {
        empresa_id: ctx.empresaId,
        id: { [Op.in]: pets.map((p) => p.cliente_id) },
      },
      attributes: ["id", "nome"],
    });
    const cm = new Map(clients.map((c) => [c.id, c.nome]));
    const pm = new Map(pets.map((p) => [p.id, p]));
    return {
      agenda: agenda.map((a) => ({
        ...a.toJSON(),
        petNome: pm.get(a.petId)?.nome,
        tutorNome: cm.get(pm.get(a.petId)?.cliente_id),
      })),
      indicadores: {
        consultas: counts.reduce((n, x) => n + Number(x.total), 0),
        aguardando: (cs.get("agendado") || 0) + (cs.get("checkin") || 0),
        andamento: cs.get("em_andamento") || 0,
        finalizados: cs.get("concluido") || 0,
        exames: await countsBy("exame", {
          estado: { [Op.in]: ["solicitado", "aguardando", "recebido"] },
        }),
        vacinasProximas: await countsBy("vacina", {
          proxima_data: { [Op.between]: [hoje, em30] },
          estado: { [Op.ne]: "cancelado" },
        }),
        vacinasAtrasadas: await countsBy("vacina", {
          proxima_data: { [Op.lt]: hoje },
          estado: { [Op.ne]: "cancelado" },
        }),
        retornos: await countsBy("retorno", {
          estado: { [Op.in]: ["pendente", "agendado"] },
          proxima_data: { [Op.lte]: em30 },
        }),
      },
      limitado: agenda.length === 100,
    };
  };
  s.historicoAnterior = async (ctx, id, q = {}) => {
    await S.permitir(ctx);
    await S.paciente(ctx.empresaId, id);
    const p = V.pagina(q),
      result = await ERP.Agendamento.findAndCountAll({
        where: { empresa_id: ctx.empresaId, petId: id },
        attributes: [
          "id",
          "prontuario",
          "dataAgendamento",
          "profissional",
          "status",
          "servico",
        ],
        order: [["dataAgendamento", "DESC"]],
        limit: p.limit,
        offset: p.offset,
      });
    return {
      total: result.count,
      pagina: p.pagina,
      linhas: result.rows.map((x) => ({
        ...x.toJSON(),
        prontuario: V.json(x.prontuario, []).filter(
          (r) => r.origem !== "clinica2" && r.tipo !== "clinica2",
        ),
      })),
    };
  };
}
module.exports = { instalar };
