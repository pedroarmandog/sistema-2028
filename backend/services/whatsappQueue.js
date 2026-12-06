/**
 * WhatsApp Queue Service (node-cron)
 * -----------------------------------
 * Processa a fila de envios agendados no banco de dados.
 * Executa a cada minuto verificando mensagens pendentes.
 *
 * Regras anti-spam:
 * - Delay aleatório entre envios (3s a 10s)
 * - Máximo de 10 mensagens por minuto por empresa
 * - Máximo de 3 tentativas por envio
 */

const cron = require("node-cron");
const whatsappService = require("./whatsappService");

const MAX_TENTATIVAS = 3;
let cronJob = null;
let processando = false;
const BATCH_SIZE = 10; // buscar 10 mensagens por vez
let queueBuffer = [];
let lastRunAt = 0;

/**
 * Inicia o agendador de mensagens.
 * Deve ser chamado uma única vez na inicialização do servidor.
 */
function iniciarAgendador() {
  if (cronJob) {
    console.log("[Queue] Agendador já está rodando");
    return;
  }

  // Executa a cada 5 minutos
  cronJob = cron.schedule("*/5 * * * *", async () => {
    if (processando) {
      console.log("[Queue] Ciclo anterior ainda em andamento, pulando...");
      return;
    }
    processando = true;
    try {
      try {
        await require("./marketingScheduler").executarCiclo();
      } catch (e) {
        console.warn("[Marketing] Planejamento pendente:", e.name);
      }
      await processarFila();
    } catch (err) {
      console.error("[Queue] Erro no processamento da fila:", err.message);
    } finally {
      processando = false;
      lastRunAt = Date.now();
    }
  });

  console.log(
    "✅ [Queue] Agendador de mensagens WhatsApp iniciado (executa a cada 5 minutos)",
  );
}

/**
 * Processa todos os envios pendentes que já passaram da data agendada.
 */
async function processarFila(empresaFiltro) {
  const empresa = empresaFiltro === undefined ? null : Number(empresaFiltro);
  if (
    empresaFiltro !== undefined &&
    (!Number.isSafeInteger(empresa) || empresa < 1)
  )
    throw Error("Empresa inválida.");
  const { EnvioAgendado, LogEnvio } = require("../models");
  const { Op } = require("sequelize");

  const agora = new Date();
  // contador estimado de queries desta execução
  const queriesThisRun = { count: 0 };

  // Recuperar envios presos em "enviando" há mais de 5 minutos
  const cincoMinAtras = new Date(agora.getTime() - 5 * 60 * 1000);
  try {
    if (!empresa)
      await require("../relacionamento/fila").recuperar(
        { EnvioAgendado },
        cincoMinAtras,
      );
  } catch (e) {
    console.warn("[Relacionamento] Revisão de envio pendente:", e.name);
  }
  await require("./marketingEnvios").recuperarAutomaticos(
    { EnvioAgendado },
    cincoMinAtras,
    empresa,
  );
  // recuperar envios que ficaram presos (1 query)
  try {
    queriesThisRun.count++;
    await EnvioAgendado.update(
      { status: "pendente" },
      {
        where: {
          status: "enviando",
          ...(empresa ? { empresaId: empresa } : {}),
          updatedAt: { [Op.lt]: cincoMinAtras },
        },
      },
    );
  } catch (_) {}

  const pendentes = await EnvioAgendado.findAll({
    where: {
      status: "pendente",
      ...(empresa ? { empresaId: empresa } : {}),
      dataAgendada: { [Op.lte]: agora },
      tentativas: { [Op.lt]: MAX_TENTATIVAS },
    },
    order: [
      ["dataAgendada", "ASC"],
      ["id", "ASC"],
    ],
    limit: BATCH_SIZE,
  });
  if (pendentes.length === 0) return;

  console.log(`[Queue] Processando lote de ${pendentes.length} envio(s)`);

  // Tentar reconexão uma única vez por empresa (não por envio)
  const empresasVerificadas = new Set();

  for (const envio of pendentes) {
    const empId = String(envio.empresaId || 1);
    if (!empresasVerificadas.has(empId)) {
      empresasVerificadas.add(empId);
      await tentarReconectar(empId);
    }
    console.log(
      `[Queue] Iniciando processamento do envio #${envio.id} (empresa ${empId})`,
    );
    try {
      await processarEnvio(envio, LogEnvio, queriesThisRun);
    } catch (e) {
      console.warn("[Queue] Envio preservado:", envio.id, e.name);
    }
    // Delay mínimo entre envios para evitar bursts
    await new Promise((r) => setTimeout(r, 2000));
  }

  console.log(
    `[Queue] Processado lote de ${pendentes.length} envio(s). Queries estimadas nesta execução: ${queriesThisRun.count}`,
  );
}

/**
 * Tenta reconectar o WhatsApp de uma empresa (chamado 1x por empresa por ciclo).
 */
async function tentarReconectar(empresaId) {
  if (whatsappService.isConectado(empresaId)) return;

  const fs = require("fs");
  const path = require("path");
  const SESSION_DIR = path.join(__dirname, "../../tmp/whatsapp-sessions");
  const sessionDir = [
    path.join(SESSION_DIR, `session-empresa_${empresaId}`),
    path.join(SESSION_DIR, `empresa_${empresaId}`),
  ].find((d) => fs.existsSync(d));

  if (!sessionDir) {
    console.warn(
      `[Queue] WhatsApp empresa ${empresaId} nunca foi conectado. Conecte pelo painel de Marketing.`,
    );
    return;
  }

  try {
    const status = whatsappService.obterStatus(empresaId);
    if (
      !status ||
      status.status === "desconectado" ||
      status.status === "erro"
    ) {
      console.log(
        `[Queue] Tentando reconectar empresa ${empresaId} automaticamente...`,
      );
      // Dispara reconexão em background — não bloqueia o ciclo da fila.
      // As mensagens pendentes serão processadas no próximo ciclo (5 min),
      // quando a reconexão já terá concluído.
      whatsappService.inicializarCliente(empresaId).catch((e) => {
        console.warn(
          `[Queue] Falha ao reconectar empresa ${empresaId}:`,
          e.message,
        );
      });
    }
  } catch (e) {
    console.warn(
      `[Queue] Falha ao reconectar empresa ${empresaId}:`,
      e.message,
    );
  }
}

/**
 * Processa um único envio da fila.
 */
async function processarEnvio(envio, LogEnvio, queriesCounter = { count: 0 }) {
  if (
    await require("./marketingPolitica").bloquearEnvio(
      require("../models"),
      envio,
    )
  )
    return;
  let contextoRelacionamento = envio.contexto;
  if (typeof contextoRelacionamento === "string") {
    try {
      contextoRelacionamento = JSON.parse(contextoRelacionamento);
    } catch {
      contextoRelacionamento = null;
    }
  }
  if (
    contextoRelacionamento?.relacionamentoCampanha ||
    contextoRelacionamento?.relacionamentoEvento
  ) {
    const s = require("../relacionamento").obter();
    try {
      if (s)
        await require("../relacionamento/fila").processar(
          s,
          envio,
          whatsappService,
          LogEnvio,
        );
    } catch (e) {
      console.warn("[Relacionamento] Envio preservado para revisão:", e.name);
    }
    return;
  }
  const empresaId = String(envio.empresaId || 1);

  if (!whatsappService.isConectado(empresaId)) {
    // Silencioso — o frontend mostra o alerta de fila pendente
    return;
  }

  let ctxAutomatico = envio.contexto;
  if (typeof ctxAutomatico === "string") {
    try {
      ctxAutomatico = JSON.parse(ctxAutomatico);
    } catch {
      ctxAutomatico = null;
    }
  }
  if (ctxAutomatico?.agendamentoId || ctxAutomatico?.lembreteId) {
    if (
      !(await require("./marketingEnvios").reservar(
        require("../models"),
        envio,
      ))
    )
      return;
  } else {
    // Marcar como "enviando" para evitar processamento duplicado
    try {
      queriesCounter.count++;
      if (typeof envio.constructor?.update === "function") {
        const [claim] = await envio.constructor.update(
          { status: "enviando", tentativas: envio.tentativas + 1 },
          {
            where: {
              id: envio.id,
              empresaId: envio.empresaId,
              status: "pendente",
              tentativas: envio.tentativas,
            },
          },
        );
        if (!claim) return;
        await envio.reload();
      } else
        await envio.update({
          status: "enviando",
          tentativas: envio.tentativas + 1,
        });
    } catch (e) {
      return;
    }
  }

  try {
    // Registrar log de início (não-crítico)
    try {
      queriesCounter.count++;
      await LogEnvio.create({
        empresaId: envio.empresaId,
        envioAgendadoId: envio.id,
        evento: "envio_iniciado",
        detalhes: {
          telefone: envio.telefoneDestino,
          tentativa: envio.tentativas,
        },
        mensagem: `Iniciando envio #${envio.id} para ${envio.telefoneDestino}`,
      }).catch(() => {});
    } catch (_) {}

    // Guarda autorizada: exclusiva dos envios de Planos e Pacotes. Outros contextos seguem intactos.
    let contextoPacote = envio.contexto;
    if (typeof contextoPacote === "string") {
      try {
        contextoPacote = JSON.parse(contextoPacote);
      } catch {
        contextoPacote = null;
      }
    }
    if (
      contextoPacote?.pacoteSaida &&
      !(await require("../planosPacotes").validarEnvio(envio))
    ) {
      await envio.update({
        status: "cancelado",
        erroMensagem:
          "Lembrete ou relatório não está mais autorizado pelo plano.",
      });
      return;
    }
    if (contextoPacote?.clinicaRegistroId && !(await require('../clinica2').validarEnvio(envio))) {
      await envio.update({ status: 'cancelado', erroMensagem: 'Evento clínico atualizado ou envio não autorizado.' });
      return;
    }
    // Enviar mensagem
    const argumentosEnvio = [
      empresaId,
      envio.telefoneDestino,
      envio.conteudoFinal,
      envio.imagemPath || null,
    ];
    if (contextoPacote?.clinicaRegistroId)
      argumentosEnvio.push({
        mensagemId: 'CL' + require('node:crypto').createHash('sha256').update(String(envio.id)).digest('hex').slice(0,24).toUpperCase(),
        autorizar: async () => { if (!(await require('../clinica2').validarEnvio(envio))) throw Error('Evento clínico perdeu a autorização.'); },
      });
    if (contextoPacote?.pacoteSaida)
      argumentosEnvio.push({
        mensagemId:
          "PP" +
          require("node:crypto")
            .createHash("sha256")
            .update(String(envio.id))
            .digest("hex")
            .slice(0, 24)
            .toUpperCase(),
        autorizar: async () => {
          if (!(await require("../planosPacotes").validarEnvio(envio)))
            throw Error("Envio do plano perdeu a validade.");
        },
      });
    if (
      (ctxAutomatico?.agendamentoId || ctxAutomatico?.lembreteId) &&
      !contextoPacote?.pacoteSaida && !contextoPacote?.clinicaRegistroId
    ) {
      const validar = () =>
        require("./marketingEnvios").validarAutomatico(
          require("../models"),
          envio,
        );
      if (!(await validar())) {
        await envio.update({
          status: "cancelado",
          erroMensagem: "Lembrete não está mais autorizado.",
        });
        return;
      }
      argumentosEnvio.push({
        mensagemId:
          "MA" +
          require("node:crypto")
            .createHash("sha256")
            .update(String(envio.empresaId) + ":" + envio.id)
            .digest("hex")
            .slice(0, 24)
            .toUpperCase(),
        autorizar: async () => {
          if (!(await validar())) throw Error("Lembrete perdeu a validade.");
        },
      });
    }
    const resultado = await whatsappService.enviarMensagem(...argumentosEnvio);
    if (
      contextoPacote?.pacoteSaida &&
      !resultado.sucesso &&
      !(await require("../planosPacotes").validarEnvio(envio))
    ) {
      await envio.update({
        status: "cancelado",
        erroMensagem: "Envio do plano perdeu a validade.",
      });
      return;
    }

    if (resultado.sucesso) {
      try {
        queriesCounter.count++;
        await envio.update({ status: "enviado", dataEnvio: new Date() });
      } catch (_) {}

      try {
        queriesCounter.count++;
        await LogEnvio.create({
          empresaId: envio.empresaId,
          envioAgendadoId: envio.id,
          evento: "envio_sucesso",
          detalhes: { telefone: envio.telefoneDestino },
          mensagem: `Mensagem enviada com sucesso para ${envio.telefoneDestino}`,
        }).catch(() => {});
      } catch (_) {}

      console.log(
        `[Queue] ✅ Envio #${envio.id} enviado para ${envio.telefoneDestino}`,
      );
    } else {
      // Verificar se deve cancelar (máximo de tentativas)
      const novoStatus =
        (ctxAutomatico?.agendamentoId || ctxAutomatico?.lembreteId) &&
        resultado.incerto
          ? "erro"
          : envio.tentativas >= MAX_TENTATIVAS
            ? "erro"
            : "pendente";
      try {
        queriesCounter.count++;
        await envio.update({
          status: novoStatus,
          erroMensagem: resultado.erro,
        });
      } catch (_) {}

      try {
        queriesCounter.count++;
        await LogEnvio.create({
          empresaId: envio.empresaId,
          envioAgendadoId: envio.id,
          evento: "envio_erro",
          detalhes: { telefone: envio.telefoneDestino, erro: resultado.erro },
          mensagem: `Falha no envio #${envio.id}: ${resultado.erro}`,
        }).catch(() => {});
      } catch (_) {}

      console.error(
        `[Queue] ❌ Falha no envio #${envio.id}: ${resultado.erro}`,
      );
    }
  } catch (err) {
    const novoStatus =
      ctxAutomatico?.agendamentoId || ctxAutomatico?.lembreteId
        ? "erro"
        : envio.tentativas >= MAX_TENTATIVAS
          ? "erro"
          : "pendente";
    try {
      queriesCounter.count++;
      await envio.update({ status: novoStatus, erroMensagem: err.message });
    } catch (_) {}

    try {
      queriesCounter.count++;
      await LogEnvio.create({
        empresaId: envio.empresaId,
        envioAgendadoId: envio.id,
        evento: "envio_erro",
        detalhes: { erro: err.message },
        mensagem: `Exceção no envio #${envio.id}: ${err.message}`,
      }).catch(() => {});
    } catch (_) {}

    console.error(`[Queue] Exceção no envio #${envio.id}:`, err.message);
  }
}

/**
 * Agenda um envio imediato (ex: boas-vindas ao cadastrar cliente).
 * @param {object} params
 * @param {number} params.empresaId
 * @param {number} params.mensagemAutomaticaId
 * @param {string} params.telefone
 * @param {string} params.conteudoFinal - texto com variáveis já substituídas
 * @param {string|null} params.imagemPath
 * @param {Date} params.dataAgendada
 * @param {object} params.contexto - { clienteId, petId, agendamentoId }
 */
async function agendarEnvio(params, opcoes = {}) {
  try {
    const ERP = require("../models");
    const envio = await require("./marketingEnvios").agendar(
      ERP,
      params,
      opcoes,
    );
    const acordar = () =>
      setImmediate(async () => {
        if (processando) return;
        processando = true;
        try {
          await processarFila();
        } catch (e) {
          console.warn("[Queue] Envio mantido na fila:", e.name);
        } finally {
          processando = false;
        }
      });
    if (+new Date(envio.dataAgendada) <= Date.now()) {
      if (opcoes.transaction) opcoes.transaction.afterCommit(acordar);
      else acordar();
    }
    return envio;
  } catch (e) {
    console.error("[Queue] Não foi possível agendar:", e.message);
    return null;
  }
}

/**
 * Para o agendador (útil em testes).
 */
function pararAgendador() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
    console.log("[Queue] Agendador parado");
  }
}

module.exports = {
  iniciarAgendador,
  agendarEnvio,
  pararAgendador,
  processarFila,
  processarEnvio: async (envio, ...args) => {
    await processarEnvio(envio, ...args);
    await envio.reload();
    return {
      sucesso: envio.status === "enviado",
      erro:
        envio.erroMensagem ||
        (envio.status === "enviado" ? null : "Envio ainda não concluído."),
      status: envio.status,
    };
  },
};
