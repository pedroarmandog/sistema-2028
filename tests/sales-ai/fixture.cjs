const { Sequelize } = require("sequelize"),
  crypto = require("node:crypto");
const { modelos } = require("../../backend/salesAI/modelos"),
  { cofre } = require("../../backend/salesAI/segredos"),
  { criarServico } = require("../../backend/salesAI/servico");
async function fixture(t, { fetchImpl, waOptions, workerTimers } = {}) {
  const db = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    dialectModule: require("./sqlite.cjs"),
    logging: false,
  });
  const m = modelos(db);
  await db.sync();
  const cleanup = [];
  t.after(async () => {
    for (const fn of cleanup) await fn();
    await db.close();
  });
  let now = new Date("2026-12-22T13:00:00Z");
  const sent = [],
    objects = new Map();
  const store = {
    async gravar(key, bytes) {
      objects.set(key, bytes);
    },
    async ler(key) {
      if (!objects.has(key)) throw Error("missing");
      return objects.get(key);
    },
    async excluir(key) {
      objects.delete(key);
    },
  };
  const wa = {
    state: () => ({ status: "conectado", numero: "5531999990000" }),
    enviar: async (jid, body, options) => {
      sent.push({ jid, body, options });
      return {
        key: { id: options.messageId, remoteJid: jid, fromMe: true },
        message: { conversation: body.text || "Teste" },
        status: 1,
      };
    },
    baixar: async () => {
      throw Error("no media");
    },
    parar: async () => {},
    conectar: async () => ({ status: "conectado" }),
    desconectar: async () => ({ status: "desconectado" }),
    ...waOptions,
  };
  const env = {
    SALES_AI_ENABLED: "1",
    SALES_AI_SUPER_ADMIN_IDS: "1",
    SALES_AI_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString("base64"),
  };
  const s = criarServico({
    db,
    m,
    cofre: cofre(env),
    store,
    env,
    agora: () => new Date(now),
    waFactory: (options) => {
      wa.callbacks = options;
      return wa;
    },
    ...(workerTimers ? { workerTimers } : {}),
    fetchImpl:
      fetchImpl ||
      (async () => {
        throw Error("Network disabled in tests");
      }),
  });
  await s.preparar();
  const cfg = await s.config();
  await s.configurar(
    { ...cfg, pausaGeral: false, intervaloContatoHoras: 1 },
    1,
  );
  const lead = () =>
    s.salvarLead({
      nome: "Lead Teste",
      empresa: "Pet Teste",
      telefone: "31999990000",
      autorizacao: "autorizado",
      evidencia: "Autorização fictícia do teste",
      pausado: false,
      modo: "manual",
    });
  const campaign = async (l, extra = {}) =>
    s.salvarCampanha({
      nome: "Campanha teste",
      dados: {
        publico: [l.id],
        limiteDiario: 20,
        maxTentativas: 5,
        dias: [1, 2, 3, 4, 5],
        inicio: "08:00",
        fim: "18:00",
        sequencia: [
          {
            aposHoras: 1,
            conteudos: [
              { texto: "Olá {{nome}} da {{empresa}}", intervaloSegundos: 30 },
            ],
          },
          {
            aposHoras: 2,
            conteudos: [{ texto: "Retorno {{nome}}", intervaloSegundos: 30 }],
          },
        ],
        ...extra,
      },
    });
  return {
    db,
    m,
    s,
    sent,
    store,
    objects,
    env,
    wa,
    lead,
    campaign,
    cleanup,
    now: () => new Date(now),
    advance: (ms) => (now = new Date(now.getTime() + ms)),
    setNow: (d) => (now = new Date(d)),
    inbound: async (l, text, id = crypto.randomUUID(), fromMe = false) =>
      s.receber({
        jid: l.telefone + "@s.whatsapp.net",
        id,
        nome: l.nome,
        texto: text,
        data: new Date(now),
        fromMe,
        historico: false,
      }),
  };
}
module.exports = { fixture };
