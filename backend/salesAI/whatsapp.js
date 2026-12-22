"use strict";
const crypto = require("node:crypto"),
  { Op } = require("sequelize"),
  pino = require("pino"),
  QRCode = require("qrcode");
const { erro, telefone } = require("./regras");
function criarWhatsapp({
  m,
  cofre,
  log,
  onMessage,
  onChat,
  onReceipt,
  agora = () => new Date(),
  carregar = () => import("@whiskeysockets/baileys"),
  timers = { setTimeout, clearTimeout, setInterval, clearInterval },
}) {
  let socket,
    lib,
    promise,
    epoca = 0,
    timer,
    heartbeat,
    status = "desconectado",
    qr = null,
    numero = null,
    stopped = true,
    tentativa = 0,
    queue = Promise.resolve();
  const dono = crypto.randomUUID(),
    jidPhones = new Map();
  const state = () => ({ status, qr, numero, tentativa });
  async function adquirir() {
    try {
      await m.Lease.create({
        id: "whatsapp",
        dono,
        ate: new Date(agora().getTime() + 90000),
      });
      return true;
    } catch (e) {
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
    }
    const [n] = await m.Lease.update(
      { dono, ate: new Date(agora().getTime() + 90000) },
      {
        where: {
          id: "whatsapp",
          [Op.or]: [{ dono }, { ate: { [Op.lt]: agora() } }],
        },
      },
    );
    return n === 1;
  }
  async function vivo() {
    const row = await m.Lease.findByPk("whatsapp");
    return row?.dono === dono && new Date(row.ate) > agora();
  }
  async function salvar(tipo, chave, valor) {
    if (!(await vivo()))
      throw erro("Conexão comercial perdeu a posse da sessão.", 409);
    await m.Auth.upsert({
      id: crypto
        .createHash("sha256")
        .update(tipo + ":" + chave)
        .digest("hex")
        .slice(0, 36),
      tipo,
      chave,
      valor: cofre.selar(JSON.stringify(valor, lib.BufferJSON.replacer)),
    });
  }
  async function ler(tipo, chave) {
    const r = await m.Auth.findOne({ where: { tipo, chave } });
    return r ? JSON.parse(cofre.abrir(r.valor), lib.BufferJSON.reviver) : null;
  }
  async function auth() {
    let creds = await ler("creds", "principal");
    if (!creds) {
      creds = lib.initAuthCreds();
      await salvar("creds", "principal", creds);
    }
    return {
      creds,
      keys: {
        async get(tipo, ids) {
          const out = {};
          for (const id of ids) {
            let v = await ler(tipo, id);
            if (v && tipo === "app-state-sync-key")
              v = lib.proto.Message.AppStateSyncKeyData.fromObject(v);
            if (v) out[id] = v;
          }
          return out;
        },
        async set(data) {
          if (!(await vivo()))
            throw erro("Conexão comercial perdeu a posse da sessão.", 409);
          for (const [tipo, entries] of Object.entries(data))
            for (const [key, value] of Object.entries(entries)) {
              if (value == null)
                await m.Auth.destroy({ where: { tipo, chave: key } });
              else {
                if (
                  !(await m.Auth.findOne({ where: { tipo, chave: key } })) &&
                  (await m.Auth.count()) >= 10000
                )
                  throw erro(
                    "Limite de chaves da sessão comercial atingido.",
                    409,
                  );
                await salvar(tipo, key, value);
              }
            }
        },
      },
    };
  }
  function executar(fn) {
    queue = queue.then(fn).catch(async () => {
      await log("whatsapp_evento_falhou", "", {}).catch(() => {});
    });
    return queue;
  }
  function normalizarJid(jid) {
    if (!jid) return null;
    const j = jid.replace(/:\d+@/, "@");
    if (jidPhones.has(j)) return jidPhones.get(j);
    if (j.endsWith("@s.whatsapp.net")) {
      try {
        return telefone(j.split("@")[0]) + "@s.whatsapp.net";
      } catch {}
    }
    return null;
  }
  async function mensagem(raw, historico = false) {
    const remote = raw.key?.remoteJid,
      alt = raw.key?.remoteJidAlt;
    if (remote?.endsWith("@g.us") || remote === "status@broadcast") return;
    const jid = normalizarJid(alt) || normalizarJid(remote);
    if (!jid || !raw.key?.id) return;
    let body = raw.message;
    if (body?.ephemeralMessage) body = body.ephemeralMessage.message;
    if (body?.viewOnceMessage) body = body.viewOnceMessage.message;
    if (!body) return;
    const texto =
      body.conversation ||
      body.extendedTextMessage?.text ||
      body.imageMessage?.caption ||
      body.videoMessage?.caption ||
      "";
    const audio = body.audioMessage,
      midia =
        body.imageMessage || body.videoMessage || audio || body.documentMessage;
    await onMessage({
      jid,
      nome: raw.pushName || "",
      id: raw.key.id,
      fromMe: !!raw.key.fromMe,
      texto: texto.slice(0, 6000),
      data: new Date(
        Number(raw.messageTimestamp || Math.floor(agora().getTime() / 1000)) *
          1000,
      ),
      historico,
      media: midia
        ? {
            tipo: audio
              ? "audio"
              : body.imageMessage
                ? "image"
                : body.videoMessage
                  ? "video"
                  : "document",
            tamanho: Number(midia.fileLength || 0),
            duracao: Number(midia.seconds || 0),
          }
        : null,
      raw: cofre.selar(JSON.stringify(raw, lib.BufferJSON.replacer)),
    });
  }
  async function conectar() {
    if (promise) return promise;
    if (socket && ["conectando", "conectado", "qr"].includes(status))
      return state();
    promise = (async () => {
      cofre.validar();
      if (!(await adquirir()))
        throw erro(
          "Outra instância mantém o WhatsApp comercial conectado. Aguarde a liberação.",
          409,
        );
      stopped = false;
      const gen = ++epoca;
      status = "conectando";
      qr = null;
      lib = await carregar();
      const a = await auth();
      if (!heartbeat)
        heartbeat = timers.setInterval(() => {
          void adquirir()
            .then((ok) => {
              if (!ok) fecharLocal();
            })
            .catch(() => fecharLocal());
        }, 25000);
      heartbeat?.unref?.();
      let version;
      try {
        version = (
          await lib.fetchLatestBaileysVersion({
            signal: AbortSignal.timeout(8000),
          })
        ).version;
      } catch {}
      if (stopped || gen !== epoca) return state();
      socket = (lib.default || lib.makeWASocket)({
        auth: a,
        logger: pino({ level: "silent" }),
        browser: lib.Browsers.macOS("Desktop"),
        ...(version ? { version } : {}),
        syncFullHistory: true,
        markOnlineOnConnect: false,
        connectTimeoutMs: 30000,
        getMessage: async (key) => {
          const r = await m.Message.findOne({
            where: { chave: "wa:" + key.remoteJid + ":" + key.id },
          });
          if (!r?.dados?.raw) return undefined;
          return JSON.parse(cofre.abrir(r.dados.raw), lib.BufferJSON.reviver)
            .message;
        },
      });
      const atual = socket;
      atual.ev.on("creds.update", (u) =>
        executar(async () => {
          if (gen === epoca) {
            Object.assign(a.creds, u);
            await salvar("creds", "principal", a.creds);
          }
        }),
      );
      atual.ev.on("contacts.upsert", (cs) => {
        for (const c of cs) {
          const phone = normalizarJid(c.phoneNumber || c.jid || c.id);
          if (phone && c.id) jidPhones.set(c.id, phone);
        }
      });
      atual.ev.on("messaging-history.set", (e) =>
        executar(async () => {
          if (gen !== epoca) return;
          for (const c of e.contacts || []) {
            const phone = normalizarJid(c.phoneNumber || c.jid || c.id);
            if (phone && c.id) jidPhones.set(c.id, phone);
          }
          for (const c of (e.chats || []).slice(-500)) {
            const jid = normalizarJid(c.id);
            if (jid) await onChat({ jid, nome: c.name || "" });
          }
          for (const raw of (e.messages || []).slice(-2000))
            await mensagem(raw, true);
          await log("historico_parcial", "", {
            mensagens: Math.min((e.messages || []).length, 2000),
          });
        }),
      );
      atual.ev.on("messages.upsert", (e) =>
        executar(async () => {
          if (gen !== epoca) return;
          for (const raw of (e.messages || []).slice(0, 100))
            await mensagem(raw, e.type !== "notify");
        }),
      );
      atual.ev.on("message-receipt.update", (items) =>
        executar(async () => {
          if (gen === epoca)
            for (const item of items)
              if (item.receipt?.receiptTimestamp || item.receipt?.readTimestamp)
                await onReceipt(item.key);
        }),
      );
      atual.ev.on("connection.update", (u) =>
        executar(async () => {
          if (gen !== epoca) return;
          if (u.qr) {
            qr = await QRCode.toDataURL(u.qr);
            status = "qr";
          }
          if (u.connection === "open") {
            status = "conectado";
            qr = null;
            tentativa = 0;
            numero =
              normalizarJid(atual.user?.id)?.split("@")[0] ||
              atual.user?.id?.split(":")[0] ||
              null;
            await log("whatsapp_conectado", "", {});
          }
          if (u.connection === "close") {
            status = "desconectado";
            qr = null;
            socket = null;
            const code = u.lastDisconnect?.error?.output?.statusCode;
            await log("whatsapp_desconectado", "", {
              codigo: Number(code) || 0,
            });
            if (code === lib.DisconnectReason?.loggedOut || code === 401) {
              stopped = true;
              status = "novo_qr_necessario";
              await m.Auth.destroy({ where: {} });
              return;
            }
            if (!stopped) {
              tentativa++;
              timer = timers.setTimeout(
                () => {
                  timer = null;
                  void conectar().catch(() => {
                    status = "erro";
                  });
                },
                Math.min(60000, 1000 * 2 ** Math.min(tentativa, 6)),
              );
              timer?.unref?.();
            }
          }
        }),
      );
      return state();
    })()
      .catch(async (e) => {
        status = "erro";
        fecharLocal();
        throw e;
      })
      .finally(() => {
        promise = null;
      });
    return promise;
  }
  function fecharLocal() {
    stopped = true;
    ++epoca;
    timers.clearTimeout(timer);
    timers.clearInterval(heartbeat);
    heartbeat = null;
    socket?.end?.(Error("Sessão comercial encerrada localmente."));
    socket = null;
    status = "desconectado";
    qr = null;
  }
  async function desconectar({ apagar = false } = {}) {
    stopped = true;
    const s = socket;
    fecharLocal();
    if (apagar) {
      try {
        await s?.logout?.();
      } catch {}
      if (await vivo()) await m.Auth.destroy({ where: {} });
    }
    await m.Lease.update({ ate: agora() }, { where: { id: "whatsapp", dono } });
    await log("whatsapp_desconectado_admin", "", { apagar });
    return state();
  }
  async function enviar(jid, content, { messageId } = {}) {
    if (!socket || status !== "conectado" || !(await vivo()))
      throw erro("WhatsApp comercial desconectado.", 409);
    if (!normalizarJid(jid)) throw erro("Destino comercial inválido.");
    return socket.sendMessage(jid, content, { messageId });
  }
  async function baixar(raw, max = 8 * 1048576) {
    if (!lib) lib = await carregar();
    const stream = await lib.downloadMediaMessage(
      JSON.parse(cofre.abrir(raw), lib.BufferJSON.reviver),
      "stream",
      {},
      {
        logger: pino({ level: "silent" }),
        reuploadRequest: socket?.updateMediaMessage,
      },
    );
    const chunks = [];
    let total = 0;
    try {
      for await (const chunk of stream) {
        total += chunk.length;
        if (total > max) throw erro("Mídia recebida acima do limite.");
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } finally {
      stream.destroy?.();
    }
  }
  return {
    conectar,
    desconectar,
    enviar,
    baixar,
    state,
    normalizarJid,
    parar: desconectar,
  };
}
module.exports = { criarWhatsapp };
