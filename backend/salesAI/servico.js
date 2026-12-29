"use strict";
const { Op } = require("sequelize"),
  crypto = require("node:crypto"),
  R = require("./regras");
const C = require("./confirmacao"),
  identidade = require("./identidade");
const uid = () => crypto.randomUUID(),
  plain = (r) => (r?.toJSON ? r.toJSON() : r);
function criarServico({
  db,
  m,
  cofre,
  store,
  env = process.env,
  agora = () => new Date(),
  fetchImpl,
  waFactory = require("./whatsapp").criarWhatsapp,
  waOptions = {},
  workerTimers = { setTimeout, clearTimeout },
}) {
  const dono = uid();
  let busy = false,
    timer,
    ready = false,
    recuperado = false,
    workerAtivo = false,
    acordado = false;
  async function log(evento, referencia = "", dados = {}, options = {}) {
    if ((await m.Log.count(options)) >= 10000) {
      const antigos = await m.Log.findAll({
        ...options,
        attributes: ["id"],
        order: [["createdAt", "ASC"]],
        limit: 1000,
      });
      await m.Log.destroy({
        ...options,
        where: { id: antigos.map((x) => x.id) },
      });
    }
    return m.Log.create({ id: uid(), evento, referencia, dados }, options);
  }
  async function config() {
    const row = await m.Settings.findByPk("principal");
    return {
      ...R.defaults,
      ...row?.dados,
      ia: { ...R.defaults.ia, ...row?.dados?.ia },
    };
  }
  async function segredos() {
    const row = await m.Settings.findByPk("principal");
    return {
      ...(env.SALES_AI_GROQ_KEY ? { groqKey: env.SALES_AI_GROQ_KEY } : {}),
      ...(row?.segredos ? cofre.abrir(row.segredos) : {}),
    };
  }
  async function configurar(b, admin) {
    const c = R.validarConfig(b);
    await m.Settings.update({ dados: c }, { where: { id: "principal" } });
    await log("configuracao", String(admin));
    acordarWorker();
    return c;
  }
  async function chaveGroq(v) {
    cofre.validar();
    const row = await m.Settings.findByPk("principal"),
      secrets = await segredos();
    secrets.groqKey = R.texto(v, 300);
    await row.update({ segredos: cofre.selar(secrets) });
  }
  const midias = require("./midias").criarMidias({ m, store, config });
  const groq = require("./groq").criarGroq({
    db,
    m,
    config,
    segredos,
    log,
    agora,
    ...(fetchImpl ? { fetchImpl } : {}),
  });
  const whatsapp = waFactory({
    onSync: atualizarSincronizacao,
    m,
    cofre,
    log,
    onMessage: receber,
    onChat: conversa,
    onReceipt: recibo,
    onStatus: atualizarStatus,
    onOutbound: registrarSaida,
    agora,
    ...waOptions,
  });
  async function get(M, id, options = {}) {
    const r = await M.findByPk(id, options);
    if (!r) throw R.erro("Registro comercial não encontrado.", 404);
    return r;
  }
  async function atualizarSincronizacao(dados) {
    await m.Settings.upsert({
      id: "sincronizacao",
      dados: { ...dados, registradoEm: agora().toISOString() },
    });
  }
  async function sincronizacao() {
    const row = await m.Settings.findByPk("sincronizacao");
    const total = await m.Conversation.count();
    const pendentes = await m.Conversation.count({
      where: { jid: { [Op.like]: "%@lid" } },
    });
    return {
      ...(row?.dados || {}),
      conversasRegistradas: total,
      semTelefone: pendentes,
      conexao: whatsapp.state().status,
    };
  }
  async function conversa({
    jid,
    nome,
    telefoneJid,
    aliases = [],
    nomeFonte = "sincronizacao",
    somenteExistente = false,
    ultimaMensagem = null,
  }) {
    const I = require("./identidade"),
      native = I.jid(jid),
      phone = I.pn(telefoneJid) || I.pn(native);
    if (!native) throw R.erro("Identificador de conversa individual inválido.");
    const ids = I.lista([native, phone, ...aliases]),
      canonical = phone || native;
    return db.transaction(async (transaction) => {
      const rows = await m.Conversation.findAll({
        where: { jid: ids },
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [["id", "ASC"]],
      });
      let row = rows.find((r) => r.jid === canonical) || rows[0];
      if (!row) {
        if (somenteExistente) return null;
        const cfg = await config();
        if ((await m.Conversation.count({ transaction })) >= cfg.maxLeads)
          throw R.erro("Limite de conversas comerciais atingido.", 409);
        row = await m.Conversation.create(
          {
            id: uid(),
            jid: canonical,
            nome: R.texto(nome, 150),
            ultimaMensagem,
            dados: { aliases: ids, telefoneJid: phone || null, nomeFonte },
          },
          { transaction },
        );
        return row;
      }
      const nomesPrioridade = { mensagem: 1, sincronizacao: 2, contato: 3 };
      let dados = {
        ...row.dados,
        aliases: I.lista([...(row.dados?.aliases || []), ...ids]),
        telefoneJid: phone || row.dados?.telefoneJid || null,
      };
      for (const extra of rows.filter((r) => r.id !== row.id)) {
        if (extra.leadId && row.leadId && extra.leadId !== row.leadId)
          throw R.erro(
            "Conversa com vínculos comerciais divergentes. Revise antes de importar.",
            409,
          );
        const leadId = row.leadId || extra.leadId || null;
        await m.Message.update(
          { conversationId: row.id, ...(leadId ? { leadId } : {}) },
          { where: { conversationId: extra.id }, transaction },
        );
        if (leadId && !row.leadId)
          await row.update({ leadId }, { transaction });
        dados.aliases = I.lista([
          ...dados.aliases,
          ...(extra.dados?.aliases || []),
          extra.jid,
        ]);
        if (
          extra.ultimaMensagem &&
          (!row.ultimaMensagem ||
            new Date(extra.ultimaMensagem) > new Date(row.ultimaMensagem))
        )
          await row.update(
            {
              ultimaMensagem: extra.ultimaMensagem,
              ultimoAutor: extra.ultimoAutor,
            },
            { transaction },
          );
        await extra.destroy({ transaction });
      }
      const values = {};
      if (row.jid !== canonical) values.jid = canonical;
      if (
        nome &&
        (nomesPrioridade[nomeFonte] || 1) >=
          (nomesPrioridade[row.dados?.nomeFonte] || 0)
      ) {
        if (row.nome !== R.texto(nome, 150)) values.nome = R.texto(nome, 150);
        dados.nomeFonte = nomeFonte;
      }
      if (
        ultimaMensagem &&
        (!row.ultimaMensagem ||
          new Date(ultimaMensagem) > new Date(row.ultimaMensagem))
      )
        values.ultimaMensagem = ultimaMensagem;
      if (JSON.stringify(dados) !== JSON.stringify(row.dados))
        values.dados = dados;
      if (Object.keys(values).length) await row.update(values, { transaction });
      return row;
    });
  }
  async function salvarLead(b, id, admin) {
    const old = id ? await get(m.Lead, id) : null;
    const valorTelefone = b.telefone || old?.telefone;
    const telefone =
      old && valorTelefone === old.telefone
        ? old.telefone
        : R.telefone(valorTelefone);
    if (old && telefone !== old.telefone)
      throw R.erro(
        "Para alterar o telefone, cadastre outro lead e arquive o anterior.",
      );
    const c = await config();
    if (!old && (await m.Lead.count()) >= c.maxLeads)
      throw R.erro("Limite de leads atingido.", 409);
    const valores = { telefone };
    for (const k of [
      "nome",
      "empresa",
      "cidade",
      "estado",
      "segmento",
      "origem",
      "observacoes",
      "historico",
      "interesse",
      "evidencia",
      "resumo",
    ])
      if (b[k] !== undefined)
        valores[k] = R.texto(
          b[k],
          ["observacoes", "historico"].includes(k)
            ? 4000
            : k === "resumo"
              ? 1000
              : 500,
        );
    if (b.etiquetas !== undefined)
      valores.etiquetas = Array.isArray(b.etiquetas)
        ? b.etiquetas.slice(0, 20).map((x) => R.texto(x, 40))
        : R.texto(b.etiquetas, 500).split(",").filter(Boolean);
    if (b.etapa !== undefined) {
      if (!R.etapas.includes(b.etapa)) throw R.erro("Etapa inválida.");
      valores.etapa = b.etapa;
    }
    if (b.modo !== undefined) {
      if (!["manual", "copiloto", "automatico"].includes(b.modo))
        throw R.erro("Modo inválido.");
      valores.modo = b.modo;
    }
    if (
      b.autorizacao !== undefined &&
      !["pendente", "autorizado", "descadastrado"].includes(b.autorizacao)
    )
      throw R.erro("Situação de contato inválida.");
    if (
      old?.autorizacao === "descadastrado" &&
      b.autorizacao !== undefined &&
      b.autorizacao !== "descadastrado"
    )
      throw R.erro(
        "Descadastro preservado. Nova autorização requer registro específico.",
      );
    // Disponibilidade operacional definida pelo gestor; não exige uma aprovação por lead.
    // A restrição expressa de descadastro permanece independente da importação.
    valores.autorizacao =
      old?.autorizacao === "descadastrado" || b.autorizacao === "descadastrado"
        ? "descadastrado"
        : "autorizado";
    if (!old && b.pausado === undefined) valores.pausado = false;
    for (const k of ["pessoal", "pausado", "humano"])
      if (b[k] !== undefined) valores[k] = b[k] === true;
    if (valores.autorizacao === "descadastrado") valores.pausado = true;
    for (const k of ["ultimoContato", "proximoFollowup"])
      if (b[k] !== undefined) {
        if (b[k] && isNaN(Date.parse(b[k]))) throw R.erro("Data inválida.");
        valores[k] = b[k] ? new Date(b[k]) : null;
      }
    let lead;
    if (old) {
      await cancelar(old.id, "edicao");
      await old.reload();
      lead = await old.update({ ...valores, revisao: old.revisao + 1 });
    } else lead = await m.Lead.create({ id: uid(), ...valores });
    const cv = await conversa({
      jid: telefone + "@s.whatsapp.net",
      nome: lead.nome,
    });
    await cv.update({ leadId: lead.id });
    await log("lead_salvo", lead.id, { admin });
    return lead;
  }
  async function cancelar(leadId, motivo) {
    await db.transaction(async (t) => {
      await m.Lead.increment("revisao", {
        where: { id: leadId },
        transaction: t,
      });
      await m.Followup.update(
        { estado: "cancelado" },
        {
          where: { leadId, estado: { [Op.in]: ["pendente", "preparando"] } },
          transaction: t,
        },
      );
      await m.Enrollment.update(
        { estado: "interrompido" },
        { where: { leadId, estado: "ativo" }, transaction: t },
      );
      await m.Lead.update(
        { proximoFollowup: null },
        { where: { id: leadId }, transaction: t },
      );
    });
    await log("sequencia_interrompida", leadId, { motivo });
  }
  async function assumir(id) {
    await cancelar(id, "humano");
    return (await get(m.Lead, id)).update({
      pausado: true,
      modo: "manual",
      humano: true,
    });
  }
  async function importar({
    linhas,
    mapa,
    atualizar = false,
    confirmar = false,
    admin,
  }) {
    const rows = require("./importacao").mapear(linhas, mapa),
      seen = new Set();
    for (const r of rows)
      if (r.dados) {
        r.duplicadoArquivo = seen.has(r.dados.telefone);
        seen.add(r.dados.telefone);
        const old = await m.Lead.findOne({
          where: { telefone: r.dados.telefone },
        });
        r.existente = old?.id || null;
        if (old?.autorizacao === "descadastrado")
          r.dados.autorizacao = "descadastrado";
      }
    if (!confirmar) return rows;
    const result = [];
    for (const r of rows) {
      if (r.erro || r.duplicadoArquivo || (r.existente && !atualizar)) {
        result.push({ ...r, gravado: false });
        continue;
      }
      try {
        const atual = r.existente ? await get(m.Lead, r.existente) : null;
        const lead = await salvarLead(
          {
            ...r.dados,
            pausado: atual?.pausado ?? false,
            modo: atual?.modo || "manual",
          },
          r.existente,
          admin,
        );
        result.push({ linha: r.linha, id: lead.id, gravado: true });
      } catch (e) {
        result.push({
          linha: r.linha,
          erro: e.publica ? e.message : "Não foi possível salvar.",
          gravado: false,
        });
      }
    }
    await log("importacao", "", {
      gravados: result.filter((x) => x.gravado).length,
      admin,
    });
    return result;
  }
  const liberacaoImportacao = () => ({
    autorizacao: "autorizado",
    pausado: false,
    evidencia:
      "Liberação operacional automática pelo administrador ao importar conversas para Leads.",
  });
  // Compatibilidade com rotinas antigas; iniciar() utiliza a correção unificada v62.
  async function liberarImportadosAnteriores() {
    // Uma única atualização dos cadastros gerados pelo fluxo antigo e ainda intocados.
    // Edições, atendimento humano, respostas e descadastros aumentam a revisão.
    return db.transaction(async (transaction) => {
      const [marco] = await m.Settings.findOrCreate({
        where: { id: "liberacao_importados_v52" },
        defaults: { dados: {} },
        transaction,
      });
      await marco.reload({ transaction, lock: transaction.LOCK.UPDATE });
      if (marco.dados.concluida) return 0;
      const where = {
        origem: "Conversa WhatsApp",
        autorizacao: "pendente",
        pausado: true,
        pessoal: false,
        etapa: "novo",
        revisao: 0,
        modo: "manual",
      };
      const [quantidade] = await m.Lead.update(
        { ...liberacaoImportacao(), revisao: 1 },
        { where, transaction },
      );
      await marco.update(
        { dados: { concluida: true, quantidade, em: agora().toISOString() } },
        { transaction },
      );
      await m.Log.create(
        {
          id: uid(),
          evento: "liberacao_importados_v52",
          referencia: "",
          dados: { quantidade, tipo: "liberacao_operacional" },
        },
        { transaction },
      );
      return quantidade;
    });
  }
  async function liberarPendentesAnteriores() {
    // Atualização única do estado padrão antigo. Preserva dados, descadastros e ações reais.
    return db.transaction(async (transaction) => {
      const [marco] = await m.Settings.findOrCreate({
        where: { id: "liberacao_leads_v62" },
        defaults: { dados: {} },
        transaction,
      });
      await marco.reload({ transaction, lock: transaction.LOCK.UPDATE });
      if (marco.dados.concluida) return { liberados: 0, despausados: 0 };
      const rows = await m.Lead.findAll({
        where: {
          autorizacao: "pendente",
          pessoal: false,
          etapa: { [Op.notIn]: ["convertido", "sem_interesse", "perdido"] },
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const intocados = rows
        .filter(
          (l) =>
            Number(l.revisao) === 0 &&
            l.pausado &&
            l.etapa === "novo" &&
            l.modo === "manual" &&
            !l.ultimoContato &&
            !l.ultimaEntrada &&
            !l.ultimoEnvio &&
            !l.proximoFollowup,
        )
        .map((l) => l.id);
      const protegidos = new Set();
      if (intocados.length) {
        // Vínculos existentes não são retomados por uma correção do cadastro.
        for (const Model of [m.Enrollment, m.Followup]) {
          const vinculos = await Model.findAll({
            attributes: ["leadId"],
            where: { leadId: intocados },
            transaction,
          });
          for (const v of vinculos) protegidos.add(v.leadId);
        }
      }
      const despausar = intocados.filter((id) => !protegidos.has(id));
      if (despausar.length)
        await m.Lead.update(
          { pausado: false },
          { where: { id: despausar }, transaction },
        );
      if (rows.length)
        await m.Lead.update(
          { autorizacao: "autorizado" },
          { where: { id: rows.map((l) => l.id) }, transaction },
        );
      const resultado = {
        liberados: rows.length,
        despausados: despausar.length,
      };
      await marco.update(
        { dados: { concluida: true, ...resultado, em: agora().toISOString() } },
        { transaction },
      );
      await m.Log.create(
        {
          id: uid(),
          evento: "liberacao_leads_v62",
          referencia: "",
          dados: { ...resultado, tipo: "disponibilidade_operacional" },
        },
        { transaction },
      );
      return resultado;
    });
  }
  async function importarConversa(ids, admin) {
    if (!Array.isArray(ids))
      throw R.erro(
        "A seleção de conversas não foi recebida como lista. Atualize a página e tente novamente.",
      );
    if (!ids.length)
      throw R.erro("Nenhuma conversa foi selecionada para importar.");
    if (ids.length > 100)
      throw R.erro(
        `Foram recebidas ${ids.length} conversas. Importe até 100 por vez, selecionando uma página.`,
      );
    const selecionadas = [];
    for (const id of [...new Set(ids)]) {
      const c = await get(m.Conversation, id);
      if (!require("./identidade").pn(c.jid))
        throw R.erro(
          "O WhatsApp ainda não informou o telefone de uma conversa selecionada. Aguarde a identificação ou cadastre o lead manualmente.",
        );
      selecionadas.push(c);
    }
    const out = [];
    for (const c of selecionadas) {
      if (c.leadId) continue;
      const l = await salvarLead(
        {
          nome: c.nome,
          telefone: "+" + c.jid.split("@")[0],
          origem: "Conversa WhatsApp",
          ...liberacaoImportacao(),
        },
        null,
        admin,
      );
      await c.update({ leadId: l.id });
      await m.Message.update(
        { leadId: l.id },
        { where: { conversationId: c.id } },
      );
      out.push(l);
    }
    return out;
  }
  async function receber(b) {
    if (b.fromMe && /^[A-Z0-9_-]{1,100}$/i.test(b.id || "")) {
      const saida = await m.Message.findOne({
        where: {
          direcao: "saida",
          chave: { [Op.like]: "%:" + b.id },
        },
      });
      if (saida?.dados?.jobId) {
        await registrarSaida(b.id, { raw: b.raw });
        return;
      }
    }
    const c = await conversa({
        jid: b.jid,
        telefoneJid: b.telefoneJid,
        aliases: b.aliases,
        nome: b.nome,
        nomeFonte: "mensagem",
      }),
      key = "wa:" + c.jid + ":" + b.id,
      keys = require("./identidade")
        .lista([
          b.jid,
          c.jid,
          ...(b.aliases || []),
          ...(c.dados?.aliases || []),
        ])
        .map((jid) => "wa:" + jid + ":" + b.id);
    if (await m.Message.findOne({ where: { chave: keys } })) return;
    if (c.leadId && !b.historico)
      await cancelar(c.leadId, b.fromMe ? "enviado_pelo_celular" : "resposta");
    const cfg = await config();
    if ((await m.Message.count()) >= cfg.maxMensagens) {
      if (c.leadId) {
        await cancelar(c.leadId, "limite_mensagens");
        await m.Lead.update(
          { humano: true, pausado: true },
          { where: { id: c.leadId } },
        );
      }
      return;
    }
    let mediaId = null;
    if (b.media && b.raw && b.media.tamanho <= cfg.maxArquivoMB * 1048576) {
      try {
        const bytes = await whatsapp.baixar(b.raw),
          med = await midias.salvar(bytes, "recebido-" + b.id, "Recebidas");
        mediaId = med.id;
      } catch {
        await log("midia_recebida_indisponivel", c.id, {});
      }
    }
    const msg = await m.Message.create({
      id: uid(),
      chave: key,
      leadId: c.leadId,
      conversationId: c.id,
      direcao: b.fromMe ? "saida" : "entrada",
      texto: R.texto(b.texto, 6000),
      mediaId,
      estado: b.fromMe ? "enviado" : "recebido",
      dados: {
        raw: b.raw,
        historico: !!b.historico,
        audio: b.media?.tipo === "audio",
        segundos: b.media?.duracao || 0,
      },
      createdAt: b.data,
    });
    if (!c.ultimaMensagem || new Date(b.data) >= new Date(c.ultimaMensagem))
      await c.update({
        ultimaMensagem: b.data,
        ultimoAutor: b.fromMe ? "gestor" : "lead",
      });
    if (!c.leadId || b.historico) return;
    // Echo de envio reservado pelo worker já existe com a mesma chave antes de enviar.
    const lead = await get(m.Lead, c.leadId);
    const normal = R.texto(b.texto, 6000)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (b.fromMe) {
      await lead.update({
        ultimoEnvio: b.data,
        ultimoContato: b.data,
        modo: "manual",
        pausado: true,
        humano: true,
      });
      return;
    }
    const optout =
        /(nao (quero|desejo) receber|pare de (me )?(enviar|mandar)|remova meu|retire meu|descadastr|cancelar mensagens|^sair$|^stop$)/.test(
          normal,
        ),
      semInteresse = /(sem interesse|nao (tenho|temos) interesse)/.test(normal);
    await lead.update({
      ultimaEntrada: b.data,
      ultimoContato: b.data,
      humano: true,
      ...(optout ? { autorizacao: "descadastrado", pausado: true } : {}),
      ...(semInteresse ? { etapa: "sem_interesse", pausado: true } : {}),
    });
    if (optout || semInteresse) return;
    if (!R.elegivel(lead, cfg) || lead.modo === "manual" || !cfg.ia.ativa)
      return;
    // Só a resposta nova e recente aciona IA. Histórico e recuperação não disparam respostas antigas.
    if (Math.abs(agora() - new Date(b.data)) > 5 * 60000) return;
    await m.Followup.create({
      id: uid(),
      chave: "ia:" + msg.id,
      leadId: lead.id,
      revisao: lead.revisao,
      estado: "pendente",
      devido: agora(),
      dados: { tipo: "ia", messageId: msg.id },
    });
  }
  async function registrarSaida(id, dados) {
    if (!/^[A-Z0-9_-]{1,100}$/i.test(id || "")) return;
    await db.transaction(async (transaction) => {
      const row = await m.Message.findOne({
        where: { direcao: "saida", chave: { [Op.like]: "%:" + id } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!row?.dados?.jobId) return;
      await row.update(
        {
          dados: {
            ...row.dados,
            ...(dados.destino ? { whatsappJid: dados.destino } : {}),
            ...(dados.raw ? { raw: dados.raw } : {}),
          },
        },
        { transaction },
      );
    });
  }
  async function atualizarStatus(key, update) {
    if (!/^[A-Z0-9_-]{1,100}$/i.test(key?.id || "") || key.fromMe === false)
      return;
    const status = Number(update?.status);
    if (![0, 2, 3, 4, 5].includes(status)) return;
    await db.transaction(async (transaction) => {
      const row = await m.Message.findOne({
        where: { direcao: "saida", chave: { [Op.like]: "%:" + key.id } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!row?.dados?.jobId) return;
      const jids = identidade.lista([key.remoteJid, ...(key.aliases || [])]);
      if (
        !jids.some(
          (j) =>
            row.chave === "wa:" + j + ":" + key.id ||
            row.dados.whatsappJid === j,
        )
      )
        return;
      const anterior = Number(row.dados.whatsappStatus ?? -1);
      // Eventos atrasados não rebaixam leitura/entrega nem apagam uma rejeição.
      if (
        (status === 0 && (anterior === 0 || anterior >= 3)) ||
        (status > 0 && (anterior === 0 || status <= anterior))
      )
        return;
      const falhou = status === 0;
      const codigo = falhou ? C.codigoSeguro(update.codigo) : null;
      await row.update(
        {
          estado: falhou
            ? "falhou"
            : status >= 4
              ? "lido"
              : status >= 3
                ? "entregue"
                : "enviado",
          dados: {
            ...row.dados,
            whatsappStatus: status,
            confirmadoEm: agora().toISOString(),
            ...(falhou ? { erroEnvio: codigo } : {}),
          },
        },
        { transaction },
      );
      if (falhou) {
        await m.Followup.update(
          { estado: "erro" },
          {
            where: { id: row.dados.jobId },
            transaction,
          },
        );
        // Cancela a continuação já programada desta mesma inscrição, sem reenviar
        // conteúdos possivelmente aceitos nem afetar outras campanhas do contato.
        const job = await m.Followup.findByPk(row.dados.jobId, { transaction });
        if (job?.enrollmentId)
          await m.Followup.update(
            { estado: "erro" },
            {
              where: { enrollmentId: job.enrollmentId, estado: "pendente" },
              transaction,
            },
          );
      }
      await log(
        falhou
          ? "whatsapp_envio_rejeitado"
          : status >= 3
            ? "whatsapp_entrega_confirmada"
            : "whatsapp_envio_confirmado",
        row.id,
        {
          campaignId: row.dados.campaignId,
          status,
          ...(codigo ? { codigo } : {}),
        },
        { transaction },
      );
    });
  }
  async function recibo(key, { lido = false } = {}) {
    return atualizarStatus(key, { status: lido ? 4 : 3 });
  }
  function validarIntervaloCampanha(valor) {
    if (
      !["number", "string"].includes(typeof valor) ||
      String(valor).trim() === ""
    )
      throw R.erro(
        "Informe o intervalo entre disparos em segundos (1 a 86400).",
      );
    return R.inteiro(valor, 1, 86400);
  }
  async function salvarCampanha(b, id) {
    const old = id ? await get(m.Campaign, id) : null;
    if (old?.estado === "ativa") throw R.erro("Pause a campanha para editar.");
    const d = b.dados || {},
      seq = R.sequencia(d.sequencia),
      c = await config();
    const data = {
      ...d,
      sequencia: seq,
      limiteDiario: R.inteiro(d.limiteDiario || 20, 1, 200),
      maxTentativas: R.inteiro(d.maxTentativas || 5, 1, 20),
      ...(d.intervaloEnvioSegundos !== undefined
        ? {
            intervaloEnvioSegundos: validarIntervaloCampanha(
              d.intervaloEnvioSegundos,
            ),
          }
        : old?.dados.intervaloEnvioSegundos !== undefined
          ? {
              intervaloEnvioSegundos: validarIntervaloCampanha(
                old.dados.intervaloEnvioSegundos,
              ),
            }
          : {}),
      dias: d.dias || c.dias,
      inicio: d.inicio || c.inicio,
      fim: d.fim || c.fim,
      feriados: d.feriados || [],
      publico: Array.isArray(d.publico) ? [...new Set(d.publico)] : [],
      iniciarEm: d.iniciarEm || null,
    };
    if (data.publico.length > c.maxLeads)
      throw R.erro(
        `O público ultrapassa o limite de ${c.maxLeads} leads configurado para o módulo.`,
      );
    R.hora(data.inicio);
    R.hora(data.fim);
    if (
      data.fim <= data.inicio ||
      !Array.isArray(data.dias) ||
      !data.dias.length ||
      data.dias.some((x) => !Number.isInteger(x) || x < 0 || x > 6)
    )
      throw R.erro("Janela da campanha inválida.");
    if (data.iniciarEm && isNaN(Date.parse(data.iniciarEm)))
      throw R.erro("Data de início inválida.");
    for (const s of seq)
      for (const ct of s.conteudos)
        if (ct.mediaId) await get(m.Media, ct.mediaId);
    const values = {
      nome: R.texto(b.nome, 150),
      descricao: R.texto(b.descricao, 2000),
      objetivo: R.texto(b.objetivo, 80),
      dados: data,
    };
    if (!values.nome) throw R.erro("Informe o nome da campanha.");
    if (old) {
      await m.Followup.update(
        { estado: "cancelado" },
        { where: { campaignId: old.id, estado: "pendente" } },
      );
      await m.Enrollment.update(
        { estado: "alterado" },
        { where: { campaignId: old.id, estado: "ativo" } },
      );
      return old.update({ ...values, versao: old.versao + 1 });
    }
    return m.Campaign.create({ id: uid(), ...values });
  }
  function janela(c, step, cfg) {
    return {
      ...cfg,
      ...c.dados,
      feriados: [...new Set([...cfg.feriados, ...(c.dados.feriados || [])])],
      ...(step?.dias?.length ? { dias: step.dias } : {}),
    };
  }
  async function agendar(c, e, lead, index = 0, base = agora(), options = {}) {
    const { transaction } = options;
    const steps = c.dados.sequencia;
    while (index < steps.length && !steps[index].ativo) index++;
    if (index >= steps.length || e.tentativas >= c.dados.maxTentativas) {
      await e.update({ estado: "concluido" }, { transaction });
      return;
    }
    const st = steps[index],
      cfg = options.cfg || (await config());
    let dt = new Date(base.getTime() + st.aposHoras * 3600000);
    if (st.hora) {
      const minimo = dt;
      dt = new Date(R.dia(dt) + "T" + st.hora + ":00-03:00");
      if (dt < minimo) dt = new Date(dt.getTime() + 86400000);
    }
    dt = R.proxima(dt, janela(c, st, cfg));
    await m.Followup.findOrCreate({
      transaction,
      where: {
        chave: e.id + ":" + c.versao + ":" + lead.revisao + ":" + index,
      },
      defaults: {
        id: uid(),
        leadId: lead.id,
        campaignId: c.id,
        enrollmentId: e.id,
        revisao: lead.revisao,
        devido: dt,
        dados: { indice: index, versao: c.versao, conteudos: st.conteudos },
      },
    });
    await lead.update({ proximoFollowup: dt }, { transaction });
  }
  async function estadoCampanha(id, acao, confirmar, admin) {
    const resultado = await db.transaction(async (transaction) => {
      const c = await get(m.Campaign, id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (acao === "duplicar")
        return m.Campaign.create(
          {
            id: uid(),
            nome: c.nome + " (cópia)",
            descricao: c.descricao,
            objetivo: c.objetivo,
            dados: c.dados,
            estado: "rascunho",
          },
          { transaction },
        );
      const imediato = acao === "enviar_agora";
      const ativar = ["iniciar", "retomar", "enviar_agora"].includes(acao);
      let antecipados = 0;
      if (
        !["iniciar", "pausar", "retomar", "encerrar", "enviar_agora"].includes(
          acao,
        )
      )
        throw R.erro("Ação inválida.");
      if (ativar && confirmar !== true)
        throw R.erro("Confirme explicitamente a ativação da campanha.");
      if (["encerrada"].includes(c.estado))
        throw R.erro("Campanha encerrada; duplique para criar outra.");
      if (ativar) {
        const cfg = await config();
        if (cfg.pausaGeral)
          throw R.erro("Desative a pausa geral antes de ativar a campanha.");
        if (!c.dados.publico.length) throw R.erro("Selecione o público.");
        if (imediato) {
          if (!c.dados.sequencia?.[0]?.ativo)
            throw R.erro(
              "Ative a primeira etapa para enviar a primeira mensagem agora.",
            );
          c.set("dados", {
            ...c.dados,
            iniciarEm: null,
            sequencia: c.dados.sequencia.map((st, index) =>
              index === 0 ? { ...st, aposHoras: 0, hora: null } : st,
            ),
          });
        }
        const sequencia = R.sequencia(c.dados.sequencia);
        if (!sequencia.some((st) => st.ativo))
          throw R.erro(
            "Ative pelo menos uma etapa da sequência antes de iniciar a campanha.",
          );
        const leads = [];
        for (const leadId of [...new Set(c.dados.publico)].sort()) {
          const lead = await get(m.Lead, leadId, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (R.elegivel(lead, cfg)) {
            leads.push(lead);
            for (const st of sequencia)
              if (st.ativo)
                for (const ct of st.conteudos)
                  try {
                    R.variaveis(ct.texto || "", lead, cfg);
                  } catch (error) {
                    if (!error.publica) throw error;
                    throw R.erro(
                      `${error.message}. Lead: ${lead.nome || lead.telefone}. Preencha o campo ou configure uma alternativa em Configurações.`,
                      error.status,
                    );
                  }
          }
        }
        if (!leads.length)
          throw R.erro(
            "Nenhum lead selecionado está liberado para esta campanha. Confira pausas, descadastros e etapas encerradas.",
          );
        const base = c.dados.iniciarEm
          ? new Date(Math.max(agora(), new Date(c.dados.iniciarEm)))
          : agora();
        for (const l of leads) {
          const outros = await m.Enrollment.count({
            where: {
              leadId: l.id,
              estado: "ativo",
              campaignId: { [Op.ne]: c.id },
            },
            transaction,
          });
          if (outros) continue;
          const [e, novo] = await m.Enrollment.findOrCreate({
            where: { campaignId: c.id, leadId: l.id },
            transaction,
            defaults: {
              id: uid(),
              estado: "ativo",
              revisao: l.revisao,
              dados: {},
            },
          });
          if (!novo && e.estado === "alterado") {
            await e.update(
              {
                estado: "ativo",
                tentativas: 0,
                revisao: l.revisao,
              },
              { transaction },
            );
          }
          if (
            novo ||
            (e.estado === "ativo" &&
              !(await m.Followup.count({
                where: {
                  enrollmentId: e.id,
                  revisao: l.revisao,
                  dados: { versao: c.versao },
                },
                transaction,
              })))
          )
            await agendar(c, e, l, 0, base, { transaction, cfg });
          if (
            imediato &&
            e.estado === "ativo" &&
            e.tentativas === 0 &&
            e.revisao === l.revisao
          ) {
            const primeiras = await m.Followup.findAll({
              where: {
                enrollmentId: e.id,
                campaignId: c.id,
                revisao: l.revisao,
                estado: "pendente",
                cursor: 0,
                dados: { indice: 0, versao: c.versao },
              },
              transaction,
              lock: transaction.LOCK.UPDATE,
            });
            const devido = R.proxima(
              agora(),
              janela(c, c.dados.sequencia[0], cfg),
            );
            for (const tarefa of primeiras) {
              await tarefa.update({ devido }, { transaction });
              antecipados++;
            }
            if (primeiras.length)
              await l.update({ proximoFollowup: devido }, { transaction });
          }
        }
        if (imediato && !antecipados)
          throw R.erro(
            "Não há primeiras mensagens pendentes para antecipar. Mensagens já enviadas ou com resultado incerto não serão repetidas.",
          );
        await c.update(
          { estado: "ativa", ...(imediato ? { dados: c.dados } : {}) },
          { transaction },
        );
      } else {
        await c.update(
          { estado: acao === "pausar" ? "pausada" : "encerrada" },
          { transaction },
        );
        if (acao === "encerrar") {
          await m.Followup.update(
            { estado: "cancelado" },
            { where: { campaignId: id, estado: "pendente" }, transaction },
          );
          await m.Enrollment.update(
            { estado: "encerrado" },
            { where: { campaignId: id }, transaction },
          );
        }
      }
      await log(
        "campanha_" + acao,
        id,
        { admin, ...(imediato ? { antecipados } : {}) },
        { transaction },
      );
      return imediato ? { ...plain(c), antecipados } : c;
    });
    if (["iniciar", "retomar", "enviar_agora"].includes(acao)) acordarWorker();
    return resultado;
  }
  async function manual(id, conteudos, confirmar) {
    if (confirmar !== true) throw R.erro("Confirme o envio manual.");
    const l = await get(m.Lead, id),
      cfg = await config();
    if (
      !["autorizado", "pendente"].includes(l.autorizacao) ||
      l.pessoal ||
      ["convertido", "sem_interesse", "perdido"].includes(l.etapa)
    )
      throw R.erro("Contato descadastrado, pessoal ou encerrado.");
    await assumir(id);
    await l.reload();
    const s = R.sequencia([{ aposHoras: 1, conteudos }])[0];
    return m.Followup.create({
      id: uid(),
      chave: "manual:" + uid(),
      leadId: id,
      revisao: l.revisao,
      devido: agora(),
      dados: { tipo: "manual", conteudos: s.conteudos },
    });
  }
  async function lease() {
    try {
      await m.Lease.create({
        id: "worker",
        dono,
        ate: new Date(agora().getTime() + 120000),
      });
      return true;
    } catch (e) {
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
    }
    const [n] = await m.Lease.update(
      { dono, ate: new Date(agora().getTime() + 120000) },
      {
        where: {
          id: "worker",
          [Op.or]: [{ dono }, { ate: { [Op.lt]: agora() } }],
        },
      },
    );
    return n === 1;
  }
  async function guarda(job, cfg) {
    const l = await get(m.Lead, job.leadId);
    if (
      l.revisao !== job.revisao ||
      !["autorizado", "pendente"].includes(l.autorizacao) ||
      l.pessoal ||
      [
        "convertido",
        "sem_interesse",
        ...(cfg.pararPerdidos !== false ? ["perdido"] : []),
      ].includes(l.etapa) ||
      (l.pausado && job.dados.tipo !== "manual")
    )
      throw R.erro("Lead interrompido ou indisponível.", 410);
    if (job.campaignId) {
      const c = await get(m.Campaign, job.campaignId),
        e = await get(m.Enrollment, job.enrollmentId);
      if (c.estado === "pausada") throw R.erro("Campanha pausada.", 409);
      if (
        c.estado !== "ativa" ||
        e.estado !== "ativo" ||
        job.dados.versao !== c.versao
      )
        throw R.erro("Campanha alterada ou encerrada.", 410);
      return { l, c, e };
    }
    return { l };
  }
  async function processar(job, cfg, antesDeEnviar) {
    let g;
    try {
      g = await guarda(job, cfg);
    } catch (e) {
      await job.update(
        e.status === 409
          ? { devido: new Date(agora().getTime() + 60000) }
          : { estado: "cancelado" },
      );
      return;
    }
    const { l, c, e } = g;
    const condicao = c?.dados.sequencia[job.dados.indice]?.etapas;
    if (condicao?.length && !condicao.includes(l.etapa)) {
      await job.update({ estado: "cancelado" });
      await e.update({ estado: "interrompido" });
      return;
    }
    if (
      c &&
      !R.permitido(agora(), janela(c, c.dados.sequencia[job.dados.indice], cfg))
    ) {
      await job.update({
        devido: R.proxima(
          new Date(agora().getTime() + 60000),
          janela(c, c.dados.sequencia[job.dados.indice], cfg),
        ),
      });
      return;
    }
    if (job.dados.tipo === "ia") {
      if (!cfg.ia.ativa || l.modo === "manual") {
        await job.update({ estado: "cancelado" });
        return;
      }
      const source = await get(m.Message, job.dados.messageId);
      if (agora() - new Date(source.createdAt) > 5 * 60000) {
        await job.update({ estado: "cancelado" });
        return;
      }
      try {
        if (source.dados.audio && !source.texto) {
          if (!cfg.ia.transcrever || !source.mediaId)
            throw R.erro("Áudio requer atendimento humano.");
          const med = await midias.ler(source.mediaId);
          await source.update({
            texto: await groq.transcrever(
              med.bytes,
              med.row.tipo,
              source.dados.segundos,
            ),
          });
        }
        const hist = (
          await m.Message.findAll({
            where: { leadId: l.id },
            order: [["createdAt", "DESC"]],
            limit: 8,
          })
        ).reverse();
        const out = await groq.responder(l, hist);
        await guarda(job, await config());
        await l.update({
          resumo: out.resumo,
          ...(cfg.ia.alterarEtapa && out.etapa ? { etapa: out.etapa } : {}),
        });
        if (l.modo === "copiloto") {
          await m.Message.create({
            id: uid(),
            chave: "sugestao:" + job.id,
            leadId: l.id,
            direcao: "sugestao",
            texto: out.texto,
            estado: "revisao",
            dados: {},
          });
          await job.update({ estado: "concluido" });
          return;
        }
        await job.update({
          dados: {
            ...job.dados,
            tipo: "resposta_ia",
            conteudos: [
              {
                texto: "Assistente virtual comercial do PetHub: " + out.texto,
                intervaloSegundos: 30,
              },
            ],
          },
        });
      } catch (err) {
        await l.update({ humano: true });
        await job.update({ estado: "humano" });
        await log("ia_atendimento_humano", l.id, { codigo: err.status || 503 });
        return;
      }
    }
    const tipo = job.dados.tipo,
      ct = job.dados.conteudos?.[job.cursor];
    if (!ct) {
      await job.update({ estado: "concluido" });
      return;
    }
    const janelaGlobal = R.permitido(agora(), cfg);
    if (!janelaGlobal) {
      await job.update({ devido: R.proxima(agora(), cfg) });
      return;
    }
    // Proativos respeitam intervalo entre sequências; conteúdos da mesma etapa usam seu intervalo próprio.
    if (
      !["manual", "resposta_ia"].includes(tipo) &&
      job.cursor === 0 &&
      l.ultimoEnvio &&
      agora() - new Date(l.ultimoEnvio) < cfg.intervaloContatoHoras * 3600000
    ) {
      await job.update({
        devido: R.proxima(
          new Date(
            new Date(l.ultimoEnvio).getTime() +
              cfg.intervaloContatoHoras * 3600000,
          ),
          cfg,
        ),
      });
      return;
    }
    const today = R.dia(agora()),
      inicio = new Date(today + "T00:00:00-03:00"),
      rows = await m.Message.findAll({
        where: {
          direcao: "saida",
          createdAt: {
            [Op.gte]: inicio,
            [Op.lt]: new Date(inicio.getTime() + 86400000),
          },
          estado: {
            [Op.in]: [
              "reservado",
              "aguardando_confirmacao",
              "enviado",
              "entregue",
              "lido",
              "incerto",
              "falhou",
            ],
          },
        },
        attributes: ["leadId", "dados"],
      });
    // Histórico e mensagens manuais feitas no celular não consomem a cota.
    const envios = rows.filter((x) => x.dados?.jobId && !x.dados.historico),
      campanha = c ? envios.filter((x) => x.dados.campaignId === c.id) : [],
      avulsos = envios.filter((x) => !x.dados.campaignId),
      proativos = avulsos.filter((x) => x.dados.proativo),
      atingiu = c
        ? new Set(campanha.map((x) => x.leadId)).size >= c.dados.limiteDiario &&
          !campanha.some((x) => x.leadId === l.id)
        : avulsos.length >= cfg.limiteMensagens ||
          (!["manual", "resposta_ia"].includes(tipo) &&
            new Set(proativos.map((x) => x.leadId)).size >= cfg.limiteDiario &&
            !proativos.some((x) => x.leadId === l.id));
    if (atingiu) {
      await job.update({
        devido: R.proxima(
          new Date(inicio.getTime() + 86400000),
          c ? { ...cfg, ...c.dados } : cfg,
        ),
        dados: {
          ...job.dados,
          motivoEspera: c ? "limite_diario_campanha" : "limite_diario_avulsos",
        },
      });
      return;
    }
    if ((await m.Message.count()) >= cfg.maxMensagens)
      throw R.erro("Limite de mensagens armazenadas atingido.", 409);
    const body = { ...ct, texto: R.variaveis(ct.texto || "", l, cfg) },
      content = await midias.conteudo(body);
    if (ct.mediaId && ct.texto && content.audio)
      throw R.erro("Separe o texto e o áudio em conteúdos diferentes.");
    const mid =
        "SALES" +
        crypto
          .createHash("sha256")
          .update(job.id + ":" + job.cursor)
          .digest("hex")
          .slice(0, 27)
          .toUpperCase(),
      jid = l.telefone + "@s.whatsapp.net",
      key = "wa:" + jid + ":" + mid;
    let msg = await m.Message.findOne({ where: { chave: key } });
    if (msg) {
      await job.update({ estado: "incerto" });
      return;
    }
    // Revalidar após downloads e chamadas externas, imediatamente antes de reservar o envio.
    const fresh = await config();
    if (fresh.pausaGeral || whatsapp.state().status !== "conectado") return;
    await guarda(job, fresh);
    msg = await m.Message.create({
      id: uid(),
      chave: key,
      leadId: l.id,
      direcao: "saida",
      texto: body.texto,
      mediaId: ct.mediaId || null,
      estado: "reservado",
      createdAt: agora(),
      dados: {
        jobId: job.id,
        campaignId: c?.id || null,
        proativo: !!c,
        tipo: tipo || "followup",
      },
    });
    await job.update({ estado: "enviando" });
    try {
      await guarda(job, await config());
      // Persiste a reserva do intervalo antes da chamada externa, inclusive se o resultado ficar incerto.
      await antesDeEnviar?.(c);
      const resultado = await whatsapp.enviar(jid, content, {
        messageId: mid,
        antesDeTransmitir: async () => {
          const cfgAtual = await config();
          if (cfgAtual.pausaGeral)
            throw Object.assign(R.erro("Pausa geral ativa.", 409), {
              salesCode: "PAUSA_GERAL",
            });
          await guarda(job, cfgAtual);
        },
      });
      C.validarRetorno(resultado, mid, jid);
      // Apenas submissão local. ACKs recebidos em messages.update promovem o estado.
      await m.Message.update(
        { estado: "aguardando_confirmacao" },
        {
          where: { id: msg.id, estado: "reservado" },
        },
      );
      // Uma rejeição pode chegar enquanto sendMessage ainda está retornando.
      await msg.reload();
      if (msg.estado === "falhou") return;
      await l.update({
        ultimoEnvio: agora(),
        ultimoContato: agora(),
        ...(tipo === "resposta_ia" ? { humano: false } : {}),
      });
      if (e && job.cursor === 0) await e.increment("tentativas");
      const next = job.cursor + 1;
      await job.update({
        cursor: next,
        estado: next < job.dados.conteudos.length ? "pendente" : "concluido",
        devido: new Date(agora().getTime() + ct.intervaloSegundos * 1000),
      });
      if (job.estado === "concluido" && c) {
        await e.reload();
        await l.reload();
        if (l.revisao === job.revisao && e.estado === "ativo")
          await agendar(c, e, l, job.dados.indice + 1, agora());
      }
      await log("mensagem_submetida", msg.id, { campaignId: c?.id || null });
    } catch (err) {
      await db.transaction(async (transaction) => {
        const atual = await m.Message.findByPk(msg.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        // Preservar confirmação/rejeição recebida em paralelo.
        if (!C.confirmado(atual) && atual.estado !== "falhou")
          await atual.update(
            {
              estado: err.antesDoEnvio ? "falhou" : "incerto",
              dados: {
                ...atual.dados,
                erroEnvio: C.codigoSeguro(
                  err.salesCode || err.code || err.status,
                ),
              },
            },
            { transaction },
          );
      });
      await job.update({ estado: err.antesDoEnvio ? "erro" : "incerto" });
      await l.update({ humano: true });
      await log("envio_incerto", job.id, {
        codigo: C.codigoSeguro(err.salesCode || err.code || err.status),
      });
    }
  }
  // Intervalos explícitos pertencem à campanha. O padrão global continua atendendo
  // campanhas antigas, mensagens manuais e respostas da IA.
  function esperaDisparo(campanha, dados, cfg) {
    const agoraMs = agora().getTime(),
      ultimoGlobal = Date.parse(dados?.ultimoEnvio || "");
    const explicito = campanha?.dados?.intervaloEnvioSegundos !== undefined;
    if (!explicito)
      return Number.isFinite(ultimoGlobal)
        ? Math.max(
            0,
            ultimoGlobal + cfg.intervaloEnvioSegundos * 1000 - agoraMs,
          )
        : 0;
    const intervalo =
      validarIntervaloCampanha(campanha.dados.intervaloEnvioSegundos) * 1000;
    const ultimoCampanha = Date.parse(dados?.campanhas?.[campanha.id] || "");
    // Um único socket continua serializado; campanhas diferentes não podem produzir rajadas no mesmo instante.
    return Math.max(
      0,
      Number.isFinite(ultimoGlobal) ? ultimoGlobal + 1000 - agoraMs : 0,
      Number.isFinite(ultimoCampanha)
        ? ultimoCampanha + intervalo - agoraMs
        : 0,
    );
  }
  async function registrarDisparo(lock, campanha) {
    const tempo = agora(),
      corte = tempo.getTime() - 86400000;
    const campanhas = Object.fromEntries(
      Object.entries(lock.dados?.campanhas || {}).filter(
        ([, data]) => Date.parse(data) >= corte,
      ),
    );
    if (campanha) campanhas[campanha.id] = tempo.toISOString();
    const dados = {
      ...lock.dados,
      ultimoEnvio: tempo.toISOString(),
      campanhas,
    };
    const [n] = await m.Lease.update(
      { dados, ate: new Date(tempo.getTime() + 120000) },
      { where: { id: "worker", dono, ate: { [Op.gte]: tempo } } },
    );
    if (n !== 1)
      throw R.erro(
        "A fila mudou de responsável; o envio não foi iniciado.",
        409,
      );
    lock.setDataValue("dados", dados);
  }
  const esperaWorker = (ms) =>
    Number.isFinite(ms)
      ? Math.max(1000, Math.min(15000, Math.ceil(ms)))
      : 15000;
  function agendarWorker(ms = 0) {
    if (!workerAtivo) return;
    workerTimers.clearTimeout(timer);
    timer = workerTimers.setTimeout(
      async () => {
        timer = null;
        acordado = false;
        const espera = await tick();
        if (workerAtivo) agendarWorker(acordado ? 0 : (espera ?? 15000));
      },
      Math.max(0, ms),
    );
    timer?.unref?.();
  }
  function acordarWorker() {
    if (!workerAtivo) return;
    if (busy) acordado = true;
    else agendarWorker(0);
  }
  async function tick() {
    if (busy || !ready) return 15000;
    busy = true;
    let espera = 15000;
    try {
      if (!(await lease())) return 15000;
      if (!recuperado) {
        await recuperar();
        recuperado = true;
      }
      const cfg = await config();
      if (cfg.pausaGeral || whatsapp.state().status !== "conectado")
        return 15000;
      const lock = await m.Lease.findByPk("worker"),
        campanhas = new Map(),
        bloqueadas = new Set(),
        vistos = new Set();
      let avulsasBloqueadas = false;
      // Ao bloquear uma campanha, a consulta seguinte pula todas as suas tarefas.
      // Assim uma fila grande com intervalo longo não impede outra campanha pronta.
      for (let lote = 0; lote < 10; lote++) {
        const filtros = [{ estado: "pendente" }];
        if (vistos.size) filtros.push({ id: { [Op.notIn]: [...vistos] } });
        if (bloqueadas.size)
          filtros.push({
            [Op.or]: [
              { campaignId: null },
              { campaignId: { [Op.notIn]: [...bloqueadas] } },
            ],
          });
        if (avulsasBloqueadas) filtros.push({ campaignId: { [Op.ne]: null } });
        const base = { [Op.and]: filtros };
        const jobs = await m.Followup.findAll({
          where: { [Op.and]: [base, { devido: { [Op.lte]: agora() } }] },
          order: [
            ["devido", "ASC"],
            ["id", "ASC"],
          ],
          limit: 20,
        });
        if (!jobs.length) {
          const proxima = await m.Followup.findOne({
            where: base,
            attributes: ["devido"],
            order: [["devido", "ASC"]],
          });
          if (proxima?.devido)
            espera = Math.min(espera, new Date(proxima.devido) - agora());
          return esperaWorker(espera);
        }
        for (const job of jobs) {
          if (
            job.campaignId ? bloqueadas.has(job.campaignId) : avulsasBloqueadas
          )
            continue;
          vistos.add(job.id);
          if (
            job.dados.tipo === "ia" &&
            agora() - new Date(job.devido) > 5 * 60000
          ) {
            await job.update({ estado: "cancelado" });
            continue;
          }
          if (agora() - new Date(job.devido) > cfg.atrasoMinutos * 60000) {
            await job.update({
              devido: R.proxima(new Date(agora().getTime() + 120000), cfg),
            });
            await log("tarefa_reagendada", job.id, {});
            continue;
          }
          let campanha = null;
          if (job.campaignId) {
            if (!campanhas.has(job.campaignId))
              campanhas.set(
                job.campaignId,
                await m.Campaign.findByPk(job.campaignId),
              );
            campanha = campanhas.get(job.campaignId);
          }
          const restante = esperaDisparo(campanha, lock.dados, cfg);
          if (restante > 0) {
            if (campanha?.dados.intervaloEnvioSegundos !== undefined) {
              const liberadoEm = new Date(agora().getTime() + restante);
              // Espera planejada pelo intervalo não é acúmulo causado por servidor parado.
              // Preserva datas posteriores (etapas futuras e intervalos entre conteúdos).
              await m.Followup.update(
                { devido: liberadoEm },
                {
                  where: {
                    campaignId: campanha.id,
                    estado: "pendente",
                    devido: { [Op.lt]: liberadoEm },
                  },
                },
              );
            }
            espera = Math.min(espera, restante);
            if (job.campaignId) bloqueadas.add(job.campaignId);
            else avulsasBloqueadas = true;
            continue;
          }
          let reservado = false;
          try {
            await processar(job, cfg, async (c) => {
              await registrarDisparo(lock, c);
              reservado = true;
            });
          } catch (e) {
            await job.update({
              estado: e.status === 410 ? "cancelado" : "humano",
            });
            await m.Lead.update(
              { humano: true },
              { where: { id: job.leadId } },
            );
            await log("tarefa_revisao", job.id, { codigo: e.status || 500 });
          }
          if (reservado) return 1000;
        }
      }
      return 1000;
    } catch {
      await log("worker_falhou", "", {}).catch(() => {});
      return 15000;
    } finally {
      await m.Lease.update(
        { ate: agora() },
        { where: { id: "worker", dono } },
      ).catch(() => {});
      busy = false;
    }
  }
  async function recuperar() {
    await m.Message.update(
      { estado: "incerto" },
      { where: { estado: "reservado" } },
    );
    await m.Followup.update(
      { estado: "incerto" },
      { where: { estado: "enviando" } },
    );
    await log("recuperacao", "", {});
  }
  async function preparar() {
    await m.Settings.findOrCreate({
      where: { id: "principal" },
      defaults: { dados: R.defaults },
    });
    ready = true;
  }
  async function iniciar() {
    await preparar();
    await liberarPendentesAnteriores();
    if (await lease()) {
      await recuperar();
      recuperado = true;
      await m.Lease.update({ ate: agora() }, { where: { id: "worker", dono } });
    }
    const c = await config();
    if (c.restaurarWhatsapp && (await m.Auth.count()))
      void whatsapp
        .conectar()
        .catch(() => log("restauracao_whatsapp_falhou", "", {}));
    workerAtivo = true;
    agendarWorker(0);
  }
  async function parar() {
    workerAtivo = false;
    workerTimers.clearTimeout(timer);
    ready = false;
    await whatsapp.parar();
    await m.Lease.update({ ate: agora() }, { where: { id: "worker", dono } });
  }
  async function resumo() {
    const leads = await m.Lead.findAll(),
      messages = await m.Message.findAll({
        attributes: ["leadId", "direcao", "estado", "dados", "createdAt"],
      }),
      jobs = await m.Followup.findAll({
        attributes: ["estado", "devido", "leadId", "campaignId"],
      }),
      cfg = await config();
    const out = messages.filter(
        (x) =>
          x.direcao === "saida" &&
          !x.dados?.historico &&
          !!x.dados?.jobId &&
          C.confirmado(x),
      ),
      aguardando = messages.filter(
        (x) =>
          x.direcao === "saida" &&
          x.dados?.jobId &&
          !x.dados.historico &&
          C.aguardando(x),
      ),
      falhas = messages.filter(
        (x) => x.direcao === "saida" && x.dados?.jobId && x.estado === "falhou",
      ),
      entrada = messages.filter(
        (x) => x.direcao === "entrada" && !x.dados?.historico,
      ),
      contatos = new Set(out.map((x) => x.leadId)),
      responderam = new Set(
        entrada
          .filter(
            (x) =>
              contatos.has(x.leadId) &&
              out.some(
                (y) =>
                  y.leadId === x.leadId &&
                  new Date(y.createdAt) <= new Date(x.createdAt),
              ),
          )
          .map((x) => x.leadId),
      );
    const converted = leads.filter((x) => x.etapa === "convertido").length;
    return {
      totalLeads: leads.length,
      contatadosHoje: new Set(
        out
          .filter((x) => R.dia(x.createdAt) === R.dia(agora()))
          .map((x) => x.leadId),
      ).size,
      followupsProgramados: jobs.filter((x) => x.estado === "pendente").length,
      followupsEnviados: out.filter((x) => x.dados?.proativo).length,
      aguardandoConfirmacao: aguardando.length,
      falhasEnvio: falhas.length,
      entregues: out.filter((x) => ["entregue", "lido"].includes(x.estado))
        .length,
      responderam: responderam.size,
      taxaResposta: contatos.size
        ? Math.round((responderam.size / contatos.size) * 100)
        : 0,
      conversasIA: new Set(
        out.filter((x) => x.dados?.tipo === "resposta_ia").map((x) => x.leadId),
      ).size,
      aguardandoHumano: leads.filter((x) => x.humano).length,
      interessados: leads.filter((x) => x.etapa === "interessado").length,
      demonstracoes: leads.filter((x) => x.etapa === "demonstracao").length,
      testes: leads.filter((x) => x.etapa === "teste").length,
      convertidos: converted,
      taxaConversao: leads.length
        ? Math.round((converted / leads.length) * 100)
        : 0,
      uso: await m.Usage.findOne({ where: { dia: R.dia(agora()) } }),
      whatsapp: whatsapp.state(),
      pausaGeral: cfg.pausaGeral,
      proximos: jobs
        .filter((x) => x.estado === "pendente")
        .sort((a, b) => new Date(a.devido) - new Date(b.devido))
        .slice(0, 20),
      campanhas: (await m.Campaign.findAll()).map((c) => ({
        id: c.id,
        nome: c.nome,
        estado: c.estado,
        enviadas: out.filter((x) => x.dados?.campaignId === c.id).length,
        aguardandoConfirmacao: aguardando.filter(
          (x) => x.dados.campaignId === c.id,
        ).length,
        falhas: falhas.filter((x) => x.dados.campaignId === c.id).length,
        erros: [
          ...new Set(
            [...falhas, ...aguardando]
              .filter((x) => x.dados.campaignId === c.id && x.dados.erroEnvio)
              .map((x) => C.codigoSeguro(x.dados.erroEnvio)),
          ),
        ],
        respostas: responderam.size
          ? new Set(
              entrada
                .filter((x) =>
                  out.some(
                    (y) =>
                      y.leadId === x.leadId &&
                      y.dados?.campaignId === c.id &&
                      new Date(y.createdAt) <= new Date(x.createdAt),
                  ),
                )
                .map((x) => x.leadId),
            ).size
          : 0,
      })),
    };
  }
  async function limpar() {
    const cfg = await config(),
      cut = new Date(agora().getTime() - cfg.retencaoDias * 86400000);
    await m.Log.destroy({ where: { createdAt: { [Op.lt]: cut } } });
    await m.Message.destroy({
      where: {
        createdAt: { [Op.lt]: cut },
        estado: { [Op.notIn]: ["reservado", "incerto"] },
      },
    });
    return { ok: true };
  }
  return {
    m,
    config,
    sincronizacao,
    atualizarSincronizacao,
    conversa,
    segredos,
    configurar,
    chaveGroq,
    log,
    get,
    midias,
    groq,
    whatsapp,
    salvarLead,
    cancelar,
    assumir,
    importar,
    importarConversa,
    liberarImportadosAnteriores,
    liberarPendentesAnteriores,
    receber,
    salvarCampanha,
    estadoCampanha,
    manual,
    tick,
    processar,
    recuperar,
    preparar,
    iniciar,
    parar,
    resumo,
    limpar,
    plain,
  };
}
module.exports = { criarServico };
