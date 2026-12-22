"use strict";
const R = require("./regras");
// Motor de planejamento puro: usa as mesmas regras e não importa socket ou Groq.
function simular(b, cfg, agora = new Date()) {
  const lead = {
    nome: "Lead de teste",
    empresa: "Pet shop de teste",
    cidade: "Belo Horizonte",
    segmento: "Banho e tosa",
    etapa: "novo",
    autorizacao: "autorizado",
    pausado: false,
    pessoal: false,
    ...b.lead,
  };
  const sequence = R.sequencia(
    b.sequencia || [
      {
        aposHoras: 24,
        conteudos: b.conteudos?.length
          ? b.conteudos
          : [{ texto: "Olá {{nome}}" }],
      },
    ],
  );
  const eventos = [],
    respostaHoras =
      b.respostaAposHoras == null
        ? null
        : R.inteiro(b.respostaAposHoras, 0, 8760),
    respostaEm =
      respostaHoras === null
        ? null
        : new Date(agora.getTime() + respostaHoras * 3600000);
  let cursor = new Date(agora),
    cancelado = false;
  for (const [i, step] of sequence.entries()) {
    if (!step.ativo) {
      eventos.push({ etapa: i + 1, estado: "desativada" });
      continue;
    }
    if (!R.elegivel(lead, cfg)) {
      eventos.push({
        etapa: i + 1,
        estado: "bloqueado",
        motivo: "Consentimento, etapa ou pausa do lead.",
      });
      break;
    }
    if (step.etapas.length && !step.etapas.includes(lead.etapa)) {
      eventos.push({ etapa: i + 1, estado: "condicao_nao_atendida" });
      break;
    }
    let dt = new Date(cursor.getTime() + step.aposHoras * 3600000);
    if (step.hora) {
      const min = dt;
      dt = new Date(R.dia(dt) + "T" + step.hora + ":00-03:00");
      if (dt < min) dt = new Date(dt.getTime() + 86400000);
    }
    dt = R.proxima(dt, {
      ...cfg,
      ...(step.dias?.length ? { dias: step.dias } : {}),
    });
    if (respostaEm && respostaEm <= dt) {
      eventos.push({
        etapa: i + 1,
        estado: "cancelado_por_resposta",
        data: respostaEm.toISOString(),
      });
      cancelado = true;
      break;
    }
    for (const content of step.conteudos) {
      eventos.push({
        etapa: i + 1,
        estado: "seria_enviado",
        data: dt.toISOString(),
        texto: R.variaveis(content.texto || "", lead, cfg),
        mediaId: content.mediaId || null,
        voz: content.voz,
      });
      cursor = dt;
      dt = new Date(dt.getTime() + content.intervaloSegundos * 1000);
    }
  }
  const atendimento = cancelado
    ? b.franquiaEsgotada || !cfg.ia.ativa
      ? "humano"
      : lead.modo === "automatico"
        ? "ia"
        : "revisao_humana"
    : "sem_resposta";
  return {
    simulacao: true,
    enviado: false,
    eventos,
    cancelado,
    atendimento,
    iaDisponivel: cfg.ia.ativa && !b.franquiaEsgotada,
    followupsIndependentesDaIA: true,
  };
}
module.exports = { simular };
