"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao"),
  D = require("../services/marketingDatas");
const modelos = [
  [
    "clinica_vacina_proxima",
    "Vacina próxima",
    "Olá, {nome_cliente}! A prevenção de {nome_pet} tem uma data prevista em {data_evento}. Entre em contato com {nome_empresa}.",
  ],
  [
    "clinica_vacina_atrasada",
    "Vacinação com data vencida",
    "Olá, {nome_cliente}! Há uma prevenção de {nome_pet} aguardando acompanhamento. Fale com {nome_empresa}.",
  ],
  [
    "clinica_retorno",
    "Retorno veterinário",
    "Olá, {nome_cliente}! O retorno de {nome_pet} está recomendado para {data_evento}. Fale com {nome_empresa} para agendar.",
  ],
  [
    "clinica_exame_disponivel",
    "Exame disponibilizado",
    "Olá, {nome_cliente}! Há um documento de {nome_pet} disponibilizado no aplicativo pelo estabelecimento {nome_empresa}.",
  ],
  [
    "clinica_pos_consulta",
    "Acompanhamento após consulta",
    "Olá, {nome_cliente}! Como está {nome_pet}? Se precisar, entre em contato com {nome_empresa}.",
  ],
].map(([tipo, titulo, conteudo]) => ({
  tipo,
  titulo,
  conteudo,
  ativo: false,
  icone: "fa-stethoscope",
  descricaoMarketing: "Automação clínica: ativação e preferências por empresa.",
  configuracaoEnvio: {
    dias:
      tipo === "clinica_vacina_proxima"
        ? [7]
        : ["clinica_pos_consulta", "clinica_vacina_atrasada"].includes(tipo)
          ? [1]
          : [0],
    hora: "09:00",
  },
}));
function instalar(s) {
  const { ERP, m, S } = s;
  s.modelosAutomacoes = async (ctx) => {
    await S.permitir(ctx);
    return {
      habilitada:
        V.json(
          (await m.Config.findOne({ where: { empresa_id: ctx.empresaId } }))
            ?.dados,
        ).automacoes === true,
      modelos: await ERP.MensagemAutomatica.findAll({
        where: {
          empresaId: ctx.empresaId,
          tipo: { [Op.in]: modelos.map((x) => x.tipo) },
        },
      }),
      padroes: modelos,
    };
  };
  s.configurarAutomacao = async (ctx, tipo, b) => {
    await S.gestor(ctx);
    const padrao = modelos.find((x) => x.tipo === tipo);
    if (!padrao) throw V.falha("Automação inválida.");
    const content = V.texto(
        b.restaurar ? padrao.conteudo : b.conteudo,
        6000,
        true,
      ),
      hora = V.hora(b.hora || "09:00"),
      dias = [
        ...new Set(
          (b.dias || padrao.configuracaoEnvio.dias).map((x) =>
            V.inteiro(x, 0, 365),
          ),
        ),
      ];
    return s.trans(ctx.empresaId, async (t) => {
      const rows = await ERP.MensagemAutomatica.findAll({
        where: { empresaId: ctx.empresaId, tipo },
        order: [["id", "ASC"]],
        ...s.opts(t),
      });
      let row = rows[0];
      const values = {
        titulo: padrao.titulo,
        conteudo: content,
        ativo: b.ativo === true,
        configuracaoEnvio: { hora, dias },
        descricaoMarketing: padrao.descricaoMarketing,
        icone: padrao.icone,
      };
      if (row) await row.update(values, s.opts(t));
      else
        row = await ERP.MensagemAutomatica.create(
          { empresaId: ctx.empresaId, tipo, ...values },
          s.opts(t),
        );
      for (const x of rows.slice(1))
        await x.update({ ativo: false }, s.opts(t));
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "automacao_configurada",
        row.id,
        { tipo, ativo: row.ativo },
        t,
      );
      return row;
    });
  };
  s.validarEnvio = async (envio) => {
    const c = V.json(envio.contexto),
      emp = Number(envio.empresaId);
    if (!c.clinicaRegistroId) return true;
    if (c.disparoData !== V.hoje(s.agora())) return false;
    const template = await ERP.MensagemAutomatica.findOne({
      where: {
        id: envio.mensagemAutomaticaId,
        empresaId: emp,
        ativo: true,
        tipo: c.tipoMensagem,
      },
    });
    if (!template) return false;
    const cfg = await m.Config.findOne({ where: { empresa_id: emp } });
    if (V.json(cfg?.dados).automacoes !== true) return false;
    const idx = await m.Indice.findOne({
      where: { id: c.clinicaRegistroId, empresa_id: emp },
    });
    if (
      !idx ||
      idx.estado === "cancelado" ||
      idx.versao !== Number(c.clinicaVersao)
    )
      return false;
    const ag = await ERP.Agendamento.findOne({
      where: { id: idx.agendamento_id, empresa_id: emp },
    });
    if (!ag || ag.status === "cancelado") return false;
    const { cliente } = await S.paciente(emp, idx.pet_id);
    if ([false, "nao", "não"].includes(cliente.ativo)) return false;
    const digits = (v) => String(v || "").replace(/\D/g, "");
    if (digits(cliente.telefone) !== digits(envio.telefoneDestino))
      return false;
    if (c.tipoMensagem === "clinica_retorno" && idx.estado !== "pendente")
      return false;
    if (
      c.tipoMensagem === "clinica_pos_consulta" &&
      idx.estado !== "finalizado"
    )
      return false;
    if (
      c.tipoMensagem === "clinica_exame_disponivel" &&
      (idx.estado !== "revisado" || idx.comunicacao_data !== c.cicloData)
    )
      return false;
    if (
      (c.tipoMensagem.startsWith("clinica_vacina") ||
        c.tipoMensagem === "clinica_retorno") &&
      idx.proxima_data !== c.cicloData
    )
      return false;
    const permitir =
      s.comunicacao || require("../services/clienteComunicacao").verificar;
    const access = await permitir(emp, envio.telefoneDestino);
    if (!access?.permitido) return false;
    if (c.tipoMensagem === "clinica_exame_disponivel") {
      const docs = await m.Documento.count({
        where: { empresa_id: emp, registro_id: idx.id, compartilhado: true },
      });
      if (!docs) return false;
    }
    return true;
  };
  s.processarAutomacoes = async () => {
    let configCursor = "",
      avaliadas = 0,
      agendadas = 0;
    while (true) {
      const configs = await m.Config.findAll({
        where: { id: { [Op.gt]: configCursor } },
        order: [["id", "ASC"]],
        limit: 100,
      });
      if (!configs.length) break;
      for (const cfg of configs) {
        configCursor = cfg.id;
        const config = V.json(cfg.dados);
        if (config.automacoes !== true) continue;
        const emp = cfg.empresa_id,
          hoje = V.hoje(s.agora()),
          desde = config.ativadoEm || hoje;
        const templates = await ERP.MensagemAutomatica.findAll({
          where: {
            empresaId: emp,
            ativo: true,
            tipo: { [Op.in]: modelos.map((x) => x.tipo) },
          },
          order: [["id", "ASC"]],
        });
        for (const tpl of templates) {
          const tc = V.json(tpl.configuracaoEnvio),
            offsets =
              tpl.tipo === "clinica_exame_disponivel" ? [0] : tc.dias || [0];
          for (const offset of offsets) {
            const atraso = [
                "clinica_vacina_atrasada",
                "clinica_pos_consulta",
              ].includes(tpl.tipo),
              date = D.somar(hoje, atraso ? -Number(offset) : Number(offset));
            if (date < desde) continue;
            const vacina = tpl.tipo.startsWith("clinica_vacina"),
              retorno = tpl.tipo === "clinica_retorno",
              exame = tpl.tipo === "clinica_exame_disponivel";
            const where = {
              empresa_id: emp,
              origem: "clinica2",
              tipo: vacina
                ? { [Op.in]: ["vacina", "vermifugo", "antiparasitario"] }
                : retorno
                  ? "retorno"
                  : exame
                    ? "exame"
                    : "consulta",
              estado: vacina
                ? { [Op.ne]: "cancelado" }
                : retorno
                  ? "pendente"
                  : exame
                    ? "revisado"
                    : "finalizado",
              ...(exame
                ? { comunicacao_data: hoje }
                : vacina || retorno
                  ? { proxima_data: date }
                  : {
                      updatedAt: {
                        [Op.gte]: V.instante(date, "00:00"),
                        [Op.lt]: new Date(
                          +V.instante(date, "00:00") + 86400000,
                        ),
                      },
                    }),
            };
            let cursor = "";
            while (true) {
              const rows = await m.Indice.findAll({
                where: { ...where, id: { [Op.gt]: cursor } },
                order: [["id", "ASC"]],
                limit: 100,
              });
              if (!rows.length) break;
              for (const index of rows) {
                cursor = index.id;
                avaliadas++;
                await s.trans(emp, async (t) => {
                  const idx = await S.proprio(m.Indice, emp, index.id, t);
                  if (idx.versao !== index.versao) return;
                  const { pet, cliente } = await S.paciente(emp, idx.pet_id, t);
                  if (
                    !cliente.telefone ||
                    [false, "nao", "não"].includes(cliente.ativo)
                  )
                    return;
                  const permitir =
                    s.comunicacao ||
                    require("../services/clienteComunicacao").verificar;
                  const access = await permitir(emp, cliente.telefone);
                  if (access?.permitido !== true) return;
                  const ag = await S.proprio(
                    ERP.Agendamento,
                    emp,
                    idx.agendamento_id,
                    t,
                  );
                  if (ag.status === "cancelado") return;
                  if (
                    exame &&
                    !(await m.Documento.count({
                      where: {
                        empresa_id: emp,
                        registro_id: idx.id,
                        compartilhado: true,
                      },
                      ...s.opts(t),
                    }))
                  )
                    return;
                  const empresa = await ERP.Empresa.findByPk(emp, s.opts(t)),
                    ctx = {
                      clinicaRegistroId: idx.id,
                      clinicaVersao: idx.versao,
                      tipoMensagem: tpl.tipo,
                      cicloData: exame
                        ? idx.comunicacao_data
                        : idx.proxima_data || date,
                      disparoData: hoje,
                      petId: pet.id,
                      clienteId: cliente.id,
                      agendamentoId: idx.agendamento_id,
                    };
                  const vars = {
                      nome_cliente: cliente.nome,
                      nome_pet: pet.nome,
                      nome_empresa:
                        empresa.nomeFantasia ||
                        empresa.nome ||
                        empresa.razaoSocial,
                      data_evento: date.split("-").reverse().join("/"),
                    },
                    text = tpl.conteudo.replace(
                      /\{([a-z_]+)\}/g,
                      (a, k) => vars[k] ?? a,
                    );
                  await require("../services/marketingEnvios").agendar(
                    ERP,
                    {
                      empresaId: emp,
                      mensagemAutomaticaId: tpl.id,
                      telefone: cliente.telefone,
                      conteudoFinal: text,
                      dataAgendada: D.instante(hoje, tc.hora || "09:00"),
                      contexto: ctx,
                    },
                    { transaction: t },
                  );
                  agendadas++;
                });
              }
            }
          }
        }
      }
    }
    return { avaliadas, agendadas };
  };
}
module.exports = { modelos, instalar };
