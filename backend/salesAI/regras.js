"use strict";
const etapas = [
  "novo",
  "primeiro_contato",
  "aguardando_resposta",
  "followup",
  "interessado",
  "negociacao",
  "demonstracao",
  "teste",
  "pagamento",
  "convertido",
  "sem_interesse",
  "perdido",
];
const erro = (m, status = 400) =>
  Object.assign(Error(m), { status, publica: true });
const defaults = {
  pausaGeral: true,
  limiteDiario: 20,
  limiteMensagens: 100,
  intervaloContatoHoras: 24,
  dias: [1, 2, 3, 4, 5],
  inicio: "08:00",
  fim: "18:00",
  feriados: [],
  atrasoMinutos: 15,
  intervaloEnvioSegundos: 60,
  retencaoDias: 180,
  maxLeads: 5000,
  maxMensagens: 20000,
  storageMB: 100,
  maxArquivoMB: 8,
  variaveis: {},
  alternativas: {},
  ia: {
    ativa: false,
    franquiaGratuitaConfirmada: false,
    modelo: "",
    limiteDiario: 40,
    limiteTokens: 20000,
    whisper: "whisper-large-v3-turbo",
    transcrever: false,
    alterarEtapa: false,
    conhecimento: "",
    tom: "Profissional, objetivo e cordial.",
  },
};
const texto = (v, max = 1000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
function inteiro(v, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max)
    throw erro(`Informe um número entre ${min} e ${max}.`);
  return n;
}
function telefone(v) {
  let n = texto(v, 40).replace(/\D/g, "");
  if (!/^\s*\+/.test(String(v)) && (n.length === 10 || n.length === 11))
    n = "55" + n;
  if (!/^[1-9]\d{9,14}$/.test(n))
    throw erro("Telefone inválido; informe país e DDD.");
  return n;
}
function hora(v) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v || ""))
    throw erro("Horário inválido.");
  return v;
}
function partes(d) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
}
function dia(d) {
  const p = partes(d);
  return `${p.year}-${p.month}-${p.day}`;
}
function permitido(d, c) {
  const p = partes(d),
    ymd = dia(d),
    h = p.hour + ":" + p.minute,
    sem = new Date(ymd + "T12:00:00Z").getUTCDay();
  return (
    c.dias.includes(sem) &&
    !c.feriados.includes(ymd) &&
    h >= c.inicio &&
    h < c.fim
  );
}
function proxima(d, c) {
  let dt = new Date(d);
  for (let i = 0; i < 527040; i++) {
    if (permitido(dt, c)) return dt;
    dt = new Date(dt.getTime() + 60000);
  }
  throw erro("Sem dia de envio disponível no próximo ano.");
}
function variaveis(template, lead, cfg) {
  const values = {
    ...cfg.variaveis,
    nome: lead.nome,
    empresa: lead.empresa,
    cidade: lead.cidade,
    segmento: lead.segmento,
    data_ultimo_contato: lead.ultimoContato
      ? dia(new Date(lead.ultimoContato))
      : "",
    etapa_funil: lead.etapa,
  };
  const out = texto(template, 6000).replace(
    /\{\{\s*([a-z_]+)\s*\}\}/g,
    (_, k) => {
      const v =
        values[k] || cfg.alternativas[k] || (k === "nome" ? "tudo bem" : "");
      if (!v) throw erro("Variável sem valor: " + k);
      return String(v);
    },
  );
  if (/\{\{|\}\}/.test(out)) throw erro("Variável inválida na mensagem.");
  return out;
}
function elegivel(l, cfg) {
  return (
    !!l &&
    ["autorizado", "pendente"].includes(l.autorizacao) &&
    !l.pessoal &&
    !l.pausado &&
    ![
      "convertido",
      "sem_interesse",
      ...(cfg.pararPerdidos !== false ? ["perdido"] : []),
    ].includes(l.etapa)
  );
}
function validarConfig(b) {
  const c = { ...defaults, ...b, ia: { ...defaults.ia, ...b.ia } };
  for (const [o, keys] of [
    [c, ["pausaGeral"]],
    [
      c.ia,
      ["ativa", "franquiaGratuitaConfirmada", "transcrever", "alterarEtapa"],
    ],
  ])
    for (const k of keys)
      if (typeof o[k] !== "boolean") throw erro("Opção inválida: " + k);
  for (const key of ["variaveis", "alternativas"]) {
    if (!c[key] || Array.isArray(c[key]) || typeof c[key] !== "object")
      throw erro("Variáveis inválidas.");
    if (Object.keys(c[key]).length > 40) throw erro("Use até 40 variáveis.");
    for (const [k, v] of Object.entries(c[key])) {
      if (!/^[a-z_]{1,50}$/.test(k) || typeof v !== "string" || v.length > 500)
        throw erro("Variável inválida.");
    }
  }
  if (c.ia.modelo && !/^[a-zA-Z0-9_.:\/-]{1,120}$/.test(c.ia.modelo))
    throw erro("Modelo inválido.");
  for (const [k, min, max] of [
    ["limiteDiario", 1, 200],
    ["limiteMensagens", 1, 500],
    ["intervaloContatoHoras", 1, 720],
    ["intervaloEnvioSegundos", 30, 3600],
    ["storageMB", 1, 100],
    ["maxArquivoMB", 1, 8],
    ["retencaoDias", 7, 365],
    ["maxLeads", 1, 5000],
    ["maxMensagens", 100, 20000],
  ])
    c[k] = inteiro(c[k], min, max);
  c.dias = [...new Set(c.dias)].map((v) => inteiro(v, 0, 6));
  if (!c.dias.length) throw erro("Selecione dias de envio.");
  hora(c.inicio);
  hora(c.fim);
  if (c.fim <= c.inicio) throw erro("O horário final deve ser após o inicial.");
  if (
    !Array.isArray(c.feriados) ||
    c.feriados.length > 400 ||
    c.feriados.some((v) => !/^\d{4}-\d{2}-\d{2}$/.test(v))
  )
    throw erro("Feriados inválidos.");
  c.ia.limiteDiario = inteiro(c.ia.limiteDiario, 1, 500);
  c.ia.limiteTokens = inteiro(c.ia.limiteTokens, 1000, 100000);
  c.ia.conhecimento = texto(c.ia.conhecimento, 18000);
  c.ia.tom = texto(c.ia.tom, 500);
  c.variaveis = c.variaveis || {};
  c.alternativas = c.alternativas || {};
  return c;
}
function sequencia(b) {
  if (!Array.isArray(b) || !b.length || b.length > 20)
    throw erro("Use de 1 a 20 etapas.");
  return b.map((s, i) => ({
    ativo: s.ativo !== false,
    aposHoras: inteiro(
      s.aposHoras ?? (i === 0 ? 0 : 24),
      i === 0 ? 0 : 1,
      8760,
    ),
    dias: s.dias?.map((v) => inteiro(v, 0, 6)),
    hora: s.hora ? hora(s.hora) : null,
    etapas: s.etapas?.filter((x) => etapas.includes(x)) || [],
    conteudos: (() => {
      if (
        !Array.isArray(s.conteudos) ||
        !s.conteudos.length ||
        s.conteudos.length > 10
      )
        throw erro("Cada etapa deve ter de 1 a 10 conteúdos.");
      return s.conteudos.map((c) => {
        const v = {
          texto: texto(c.texto, 6000),
          mediaId: c.mediaId || null,
          voz: c.voz === true,
          intervaloSegundos: inteiro(c.intervaloSegundos ?? 30, 30, 3600),
        };
        if (!v.texto && !v.mediaId)
          throw erro("Conteúdo vazio na etapa " + (i + 1));
        return v;
      });
    })(),
  }));
}
module.exports = {
  etapas,
  erro,
  defaults,
  texto,
  inteiro,
  telefone,
  hora,
  dia,
  permitido,
  proxima,
  variaveis,
  elegivel,
  validarConfig,
  sequencia,
};
