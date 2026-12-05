"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao"),
  E = require("./extrato");
const modelos = [
  [
    "pet_chegou",
    "Pet chegou ao estabelecimento",
    "Olá, {nome_tutor}! {nome_pet} chegou ao {nome_empresa}. 🐾",
  ],
  [
    "atendimento_iniciado",
    "Atendimento iniciado",
    "Olá, {nome_tutor}! Iniciamos o atendimento de {nome_pet}.",
  ],
  // pet_pronto já existe: conservar conteúdo, ativação e disparo antigos.
  [
    "atendimento_finalizado",
    "Atendimento finalizado",
    "Olá, {nome_tutor}! O atendimento de {nome_pet} foi finalizado. Obrigado! {nome_empresa}",
  ],
  ["extrato_pacote", "Extrato atualizado do pacote", E.padrao],
  [
    "pacote_proximo_acabar",
    "Pacote próximo de acabar",
    "Olá, {nome_tutor}! O plano {nome_plano} de {nome_pet} está próximo do fim.\n{resumo_servicos}",
  ],
  [
    "pacote_finalizado",
    "Pacote finalizado",
    "Olá, {nome_tutor}! Todos os serviços de {nome_plano} foram utilizados. Vamos renovar? {nome_empresa}",
  ],
  [
    "renovacao_pacote_proxima",
    "Renovação de pacote próxima",
    "Olá, {nome_tutor}! O plano {nome_plano} de {nome_pet} vence em {validade_plano}.\n{resumo_servicos}",
  ],
  [
    "pacote_renovado",
    "Pacote renovado",
    "Olá, {nome_tutor}! O pacote {nome_plano} de {nome_pet} foi renovado! Validade: {validade_plano}.",
  ],
].map(([tipo, titulo, conteudo]) => ({
  tipo,
  titulo,
  conteudo,
  ativo: false,
  configuracaoEnvio: {
    atrasoMinutos: 0,
    diasAntes: 3,
    hora: "09:00",
    limiar: 1,
  },
  icone: "fas fa-paw",
  descricaoMarketing:
    "Automação integrada aos dados reais de atendimento e pacotes.",
}));
function criar(s) {
  const { ERP, m } = s;
  async function seed(emp) {
    for (const d of modelos)
      await ERP.MensagemAutomatica.findOrCreate({
        where: { empresaId: emp, tipo: d.tipo },
        defaults: { ...d, empresaId: emp },
        logging: false,
      });
  }
  async function habilitada(emp, t) {
    try {
      const c = await s.config(emp, t);
      return (
        !!(c?.ativo && V.json(c.dados).automacoes) && !(await s.bloqueada(emp))
      );
    } catch {
      return false;
    }
  }
  async function registrar(emp, tipo, ref, chave, dados = {}, t) {
    if (
      require("../services/marketingPolitica").suprimida(tipo) ||
      !modelos.some((x) => x.tipo === tipo) ||
      !(await habilitada(emp, t))
    )
      return null;
    const template = await ERP.MensagemAutomatica.findOne({
      where: { empresaId: emp, tipo, ativo: true },
      transaction: t,
    });
    if (!template) return null;
    const cfg = V.json(template.configuracaoEnvio);
    const [evento, criado] = await m.Evento.findOrCreate({
      where: { empresa_id: emp, chave: tipo + ":" + chave },
      defaults: {
        tipo,
        referencia: String(ref),
        dados: { ...dados, template_id: template.id },
        estado: "pendente",
      },
      transaction: t,
    });
    const acordar = () => {
      if (s.acordar) s.acordar(emp);
    };
    if (criado) {
      if (t)
        t.afterCommit(() => {
          setImmediate(acordar);
        });
      else setImmediate(acordar);
    }
    return evento;
  }

  async function agenda(ag, values, t) {
    const status = values.status;
    if (!status || status === ag.status) return;
    const tipo = {
      checkin: "pet_chegou",
      em_andamento: "atendimento_iniciado",
      iniciado: "atendimento_iniciado",
      concluido: "atendimento_finalizado",
    }[status];
    if (tipo)
      await registrar(
        ag.empresa_id,
        tipo,
        ag.id,
        String(ag.id),
        { agendamento_id: ag.id },
        t,
      );
  }
  async function contexto(emp, e, t) {
    const d = V.json(e.dados);
    if (d.contrato_id) {
      const x = await E.consultar(s, emp, d.contrato_id, { transaction: t });
      if (
        ["cancelado", "estornado", "renovado"].includes(x.estado) &&
        e.tipo !== "pacote_renovado"
      )
        throw V.erro("Contrato não permite esta notificação.", 409);
      if (e.tipo === "pacote_finalizado" && x.restantes !== 0)
        throw V.erro("O saldo do pacote mudou.", 409);
      if (
        e.tipo === "pacote_proximo_acabar" &&
        (x.restantes < 1 || x.restantes > Number(d.limiar || 1))
      )
        throw V.erro("O saldo do pacote mudou.", 409);
      if (e.tipo === "renovacao_pacote_proxima" && x.renovacao)
        throw V.erro("O pacote já foi renovado.", 409);
      return {
        cliente_id: x.cliente.id,
        pet_id: x.pet.id,
        vars: E.variaveis(x),
        extrato: x,
      };
    }
    const a = await ERP.Agendamento.findOne({
      where: { id: d.agendamento_id || e.referencia, empresa_id: emp },
      transaction: t,
    });
    if (!a || a.status === "cancelado")
      throw V.erro("Atendimento indisponível.", 409);
    const pet = await ERP.Pet.findOne({
      where: {
        id: a.petId,
        [Op.or]: [{ empresa_id: emp }, { empresa_id: null }],
      },
      transaction: t,
    });
    if (!pet) throw V.erro("Pet indisponível.", 409);
    const c = await ERP.Cliente.findOne({
        where: { id: pet.cliente_id, empresa_id: emp },
        transaction: t,
      }),
      empresa = await ERP.Empresa.findByPk(emp, { transaction: t });
    if (!c) throw V.erro("Cliente indisponível.", 409);
    return {
      cliente_id: c.id,
      pet_id: pet.id,
      vars: {
        nome_tutor: c.nome,
        nome_cliente: c.nome,
        nome_pet: pet.nome,
        nome_empresa: empresa.nomeFantasia || empresa.nome,
        servico_realizado: a.servico,
      },
    };
  }
  async function descobrir(emp, desde, cursor) {
    const p = s.pacotes();
    if (!p || !(await p.disponivel())) return;
    const legado = await p.config(emp, undefined, false);
    const audits = await p.m.Evento.findAll({
      where: {
        empresa_id: emp,
        acao: {
          [Op.in]: [
            "checkin",
            "checkout",
            "renovacao",
            "chegada_agenda",
            "inicio_agenda",
          ],
        },
        ...(cursor
          ? {
              [Op.or]: [
                { createdAt: { [Op.gt]: new Date(cursor.em) } },
                { createdAt: new Date(cursor.em), id: { [Op.gt]: cursor.id } },
              ],
            }
          : { createdAt: { [Op.gte]: desde } }),
      },
      order: [
        ["createdAt", "ASC"],
        ["id", "ASC"],
      ],
      limit: 500,
    });
    let ultimoProcessado = null;
    for (const a of audits) {
      const anterior = ultimoProcessado;
      ultimoProcessado = a;
      try {
        if (a.acao === "renovacao") {
          await registrar(emp, "pacote_renovado", a.referencia, a.referencia, {
            contrato_id: a.referencia,
          });
          continue;
        }
        const at = await p.m.Atendimento.findOne({
          where: { empresa_id: emp, id: a.referencia },
        });
        if (!at) continue;
        if (a.acao === "inicio_agenda") {
          await registrar(
            emp,
            "atendimento_iniciado",
            at.agendamento_id,
            String(at.agendamento_id),
            { agendamento_id: at.agendamento_id },
          );
          continue;
        }
        if (["checkin", "chegada_agenda"].includes(a.acao)) {
          await registrar(
            emp,
            "pet_chegou",
            at.agendamento_id,
            String(at.agendamento_id),
            { agendamento_id: at.agendamento_id },
          );
          continue;
        }
        await registrar(
          emp,
          "atendimento_finalizado",
          at.agendamento_id,
          String(at.agendamento_id),
          { agendamento_id: at.agendamento_id },
        );
        const v = await p.m.Vinculo.findOne({
          where: { empresa_id: emp, agendamento_id: at.agendamento_id },
        });
        if (!v) continue;
        await registrar(emp, "extrato_pacote", v.contrato_id, at.id, {
          contrato_id: v.contrato_id,
          atendimento_id: at.id,
        });
        const x = await E.consultar(s, emp, v.contrato_id);
        if (x.restantes === 0 && !(legado.lembretes || []).includes("esgotado"))
          await registrar(
            emp,
            "pacote_finalizado",
            v.contrato_id,
            v.contrato_id,
            { contrato_id: v.contrato_id },
          );
        const tmpl = await ERP.MensagemAutomatica.findOne({
          where: { empresaId: emp, tipo: "pacote_proximo_acabar", ativo: true },
        });
        const limiar = Number(V.json(tmpl?.configuracaoEnvio).limiar || 1);
        if (
          x.restantes > 0 &&
          x.restantes <= limiar &&
          !(x.restantes === 1 && (legado.lembretes || []).includes("saldo"))
        )
          await registrar(
            emp,
            "pacote_proximo_acabar",
            v.contrato_id,
            v.contrato_id,
            { contrato_id: v.contrato_id, limiar },
          );
      } catch (e) {
        ultimoProcessado = anterior;
        await s.auditar({ empresa: emp }, "evento_revisao", a.id, {
          erro: e.status ? e.message : "Consulta indisponível.",
        });
        break;
      }
    }
    if (ultimoProcessado)
      await s.trans(emp, async (t) => {
        const cfg = await s.config(emp, t);
        await cfg.update(
          {
            dados: {
              ...V.json(cfg.dados),
              cursor_pacotes: {
                em: ultimoProcessado.createdAt.toISOString(),
                id: ultimoProcessado.id,
              },
            },
          },
          { transaction: t },
        );
      });
    const template = await ERP.MensagemAutomatica.findOne({
      where: { empresaId: emp, tipo: "renovacao_pacote_proxima", ativo: true },
    });
    if (!template) return;
    const cfg = V.json(template.configuracaoEnvio),
      data = new Date(
        +s.agora() + V.inteiro(cfg.diasAntes ?? 3, 0, 90) * 86400000,
      ),
      fim = V.hoje(data);
    const pc = await p.config(emp, undefined, false);
    if ((pc.lembretes || []).some((x) => /^-?\d+$/.test(String(x)))) return;
    let ultimo = "";
    for (;;) {
      const contratos = await p.m.Contrato.findAll({
        where: {
          empresa_id: emp,
          estado: "ativo",
          ...(ultimo ? { id: { [Op.gt]: ultimo } } : {}),
        },
        order: [["id", "ASC"]],
        limit: 250,
      });
      if (!contratos.length) break;
      for (const c of contratos)
        if (
          V.json(c.dados).renovavel &&
          (V.json(c.dados).proximaRenovacao || c.fim) === fim
        )
          await registrar(emp, "renovacao_pacote_proxima", c.id, c.id, {
            contrato_id: c.id,
          });
      ultimo = contratos.at(-1).id;
    }
  }

  async function processar({ empresa } = {}) {
    await s.pronto();
    await require("../services/marketingPolitica").cancelarPendentes(
      ERP,
      empresa,
    );
    await m.Evento.update(
      { estado: "cancelado" },
      {
        where: {
          tipo: "atendimento_finalizado",
          estado: "pendente",
          ...(empresa ? { empresa_id: empresa } : {}),
        },
      },
    );
    const configs = await m.Config.findAll({
      where: { ativo: true, ...(empresa ? { empresa_id: empresa } : {}) },
    });
    for (const cfg of configs) {
      const emp = cfg.empresa_id;
      if (!V.json(cfg.dados).automacoes) continue;
      await seed(emp);
      try {
        await descobrir(
          emp,
          new Date(V.json(cfg.dados).automacoes_desde || cfg.createdAt),
          V.json(cfg.dados).cursor_pacotes,
        );
      } catch (e) {
        await s.auditar({ empresa: emp }, "automacao_revisao", null, {
          erro: e.status ? e.message : "Consulta indisponível.",
        });
      }
    }
    const eventos = await m.Evento.findAll({
      where: {
        estado: "pendente",
        ...(empresa ? { empresa_id: empresa } : {}),
      },
      order: [["createdAt", "ASC"]],
      limit: 50,
    });
    for (const e of eventos) {
      try {
        await s.trans(e.empresa_id, async (t) => {
          await e.reload({ transaction: t });
          if (e.estado !== "pendente") return;
          if (!(await habilitada(e.empresa_id, t))) {
            await e.update({ estado: "cancelado" }, { transaction: t });
            return;
          }
          const tpl = await ERP.MensagemAutomatica.findOne({
            where: {
              id: V.json(e.dados).template_id,
              empresaId: e.empresa_id,
              ativo: true,
            },
            transaction: t,
          });
          if (!tpl) {
            await e.update({ estado: "cancelado" }, { transaction: t });
            return;
          }
          const ctx = await contexto(e.empresa_id, e, t),
            cliente = await ERP.Cliente.findOne({
              where: { id: ctx.cliente_id, empresa_id: e.empresa_id },
              transaction: t,
            });
          const el = await s.elegibilidade(e.empresa_id, cliente);
          if (!el.permitido) {
            await e.update(
              {
                estado: "bloqueado",
                dados: { ...V.json(e.dados), motivo: el.motivo },
              },
              { transaction: t },
            );
            return;
          }
          const cfg = V.json(tpl.configuracaoEnvio),
            atraso = ["pet_chegou", "atendimento_iniciado"].includes(e.tipo)
              ? 0
              : V.inteiro(cfg.atrasoMinutos ?? 0, 0, 43200),
            quando = new Date(+e.createdAt + atraso * 60000);
          if (e.tipo === "renovacao_pacote_proxima") {
            if (!/^\d{2}:\d{2}$/.test(cfg.hora || "09:00"))
              throw V.erro("Horário inválido.");
            const d = new Date(
              V.hoje(s.agora()) + "T" + (cfg.hora || "09:00") + ":00-03:00",
            );
            if (+d > +quando) quando.setTime(+d);
          }
          const envio = await ERP.EnvioAgendado.create(
            {
              empresaId: e.empresa_id,
              mensagemAutomaticaId: tpl.id,
              telefoneDestino: V.telefone(cliente.telefone),
              conteudoFinal: V.substituir(tpl.conteudo, ctx.vars),
              imagemPath: tpl.imagemPath || null,
              status: "pendente",
              dataAgendada: quando,
              contexto: {
                relacionamentoEvento: e.id,
                clienteId: cliente.id,
                petId: ctx.pet_id,
              },
            },
            { transaction: t },
          );
          await e.update(
            {
              estado: "enfileirado",
              envio_id: envio.id,
              dados: {
                ...V.json(e.dados),
                texto_hash: V.hash(envio.conteudoFinal),
                consumo_hash: ctx.extrato
                  ? V.hash(ctx.extrato.historico)
                  : null,
              },
            },
            { transaction: t },
          );
        });
      } catch (err) {
        await e.update({
          estado: "erro",
          dados: {
            ...V.json(e.dados),
            erro: err.status ? err.message : "Preparação indisponível.",
          },
        });
      }
    }
  }
  async function validar(envio) {
    try {
      const e = await m.Evento.findOne({
        where: {
          id: V.json(envio.contexto).relacionamentoEvento,
          empresa_id: envio.empresaId,
          envio_id: envio.id,
        },
      });
      if (
        !e ||
        require("../services/marketingPolitica").suprimida(e.tipo) ||
        e.estado !== "enfileirado" ||
        !(await habilitada(envio.empresaId))
      )
        return false;
      const tpl = await ERP.MensagemAutomatica.findOne({
        where: {
          id: envio.mensagemAutomaticaId,
          empresaId: envio.empresaId,
          ativo: true,
        },
      });
      if (!tpl) return false;
      const ctx = await contexto(envio.empresaId, e);
      if (
        V.substituir(tpl.conteudo, ctx.vars) !== envio.conteudoFinal ||
        (tpl.imagemPath || null) !== (envio.imagemPath || null)
      )
        return false;
      if (
        ctx.extrato &&
        V.json(e.dados).consumo_hash !== V.hash(ctx.extrato.historico)
      )
        return false;
      const cli = await ERP.Cliente.findOne({
        where: { id: ctx.cliente_id, empresa_id: envio.empresaId },
      });
      return (
        !!cli &&
        V.telefone(cli.telefone) === V.telefone(envio.telefoneDestino) &&
        V.hash(envio.conteudoFinal) === V.json(e.dados).texto_hash &&
        (await s.elegibilidade(envio.empresaId, cli)).permitido
      );
    } catch {
      return false;
    }
  }
  return { seed, registrar, agenda, contexto, processar, validar };
}
module.exports = { criar, modelos };
