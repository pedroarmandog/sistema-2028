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
  resolverVersao = (lib) => require("./protocolo").resolver(lib),
  prazoConexaoMs = 45000,
  prazoEtapaMs = 12000,
  saida = console,
}) {
  let socket,
    lib,
    promise,
    epoca = 0,
    timer,
    heartbeat,
    watchdog,
    status = "desconectado",
    qr = null,
    numero = null,
    stopped = true,
    tentativa = 0,
    etapa = "desconectado",
    atualizadoEm = agora().toISOString(),
    ultimaFalha = null;
  const queues = {
    dados: Promise.resolve(),
    auth: Promise.resolve(),
    controle: Promise.resolve(),
  };
  const dono = crypto.randomUUID(),
    jidPhones = new Map();
  const state = () => ({
    status,
    qr,
    numero,
    tentativa,
    etapa,
    atualizadoEm,
    erro: ultimaFalha,
  });
  function marcar(novo, fase) {
    status = novo;
    etapa = fase;
    atualizadoEm = agora().toISOString();
    saida.info?.(
      `[Sales AI WhatsApp] estado=${novo} etapa=${fase}${ultimaFalha ? " codigo=" + ultimaFalha.codigo : ""}`,
    );
  }
  function erroPublico(e, fase) {
    const codigo = String(
      e?.salesCode ||
        e?.original?.code ||
        e?.code ||
        e?.name ||
        "CONEXAO_FALHOU",
    )
      .replace(/[^A-Z0-9_-]/gi, "")
      .slice(0, 60);
    let mensagem =
      "Não foi possível iniciar o WhatsApp comercial. Confira o evento Sales AI WhatsApp nos logs do Render.";
    if (e?.publica) mensagem = e.message;
    else if (codigo.startsWith("ERR_OSSL") || codigo.includes("AUTH_DECRYPT"))
      mensagem =
        "Não foi possível ler a autenticação comercial. Mantenha a chave de criptografia original ou use Esquecer autenticação somente para o Sales AI.";
    else if (codigo.includes("ETIMEDOUT") || codigo.includes("PRAZO"))
      mensagem =
        "A conexão comercial excedeu o tempo limite na etapa " +
        fase +
        ". Tente conectar novamente.";
    else if (codigo === "ER_NO_SUCH_TABLE")
      mensagem =
        "As tabelas comerciais ainda não estão disponíveis. Confira a migração do Sales AI.";
    return { codigo, mensagem, etapa: fase, data: agora().toISOString() };
  }
  async function prazo(fn, fase) {
    let h;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => {
          h = timers.setTimeout(
            () =>
              reject(
                Object.assign(Error("Prazo excedido"), {
                  salesCode: "PRAZO_" + fase.toUpperCase(),
                }),
              ),
            prazoEtapaMs,
          );
        }),
      ]);
    } finally {
      timers.clearTimeout(h);
    }
  }
  function diagnostico(evento, dados = {}) {
    void log(evento, "", dados).catch(() => {});
  }
  async function liberar() {
    await m.Lease.update(
      { ate: agora() },
      { where: { id: "whatsapp", dono } },
    ).catch(() => {});
  }
  function falhar(e, fase) {
    const failure = erroPublico(e, fase);
    fecharLocal();
    ultimaFalha = failure;
    marcar("erro", fase);
    diagnostico("whatsapp_falha", failure);
    void liberar();
    return Object.assign(erro(failure.mensagem, e?.status || 503), {
      salesCode: failure.codigo,
    });
  }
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
          [Op.or]: [{ dono }, { ate: { [Op.lte]: agora() } }],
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
    if (!r) return null;
    try {
      return JSON.parse(cofre.abrir(r.valor), lib.BufferJSON.reviver);
    } catch {
      throw Object.assign(Error("Credencial comercial ilegível"), {
        salesCode: "AUTH_DECRYPT",
      });
    }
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
  function executar(fn, fila = "dados") {
    queues[fila] = queues[fila].then(fn).catch((e) => {
      if (fila === "auth") falhar(e, "autenticacao");
      else {
        const failure = erroPublico(e, fila);
        diagnostico("whatsapp_evento_falhou", failure);
        saida.warn?.(
          `[Sales AI WhatsApp] evento=${fila} codigo=${failure.codigo}`,
        );
      }
    });
    return queues[fila];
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
  async function conectar({ recuperando = false } = {}) {
    if (promise) return promise;
    if (socket && ["conectando", "conectado", "qr"].includes(status))
      return state();
    if (!recuperando) tentativa = 0;
    ultimaFalha = null;
    marcar("conectando", "adquirindo_sessao");
    promise = (async () => {
      cofre.validar();
      if (!(await adquirir()))
        throw erro(
          "Outra instância mantém o WhatsApp comercial conectado. Aguarde a liberação.",
          409,
        );
      stopped = false;
      const gen = ++epoca;
      qr = null;
      marcar("conectando", "carregando_baileys");
      const carregada = await prazo(carregar, "carregando_baileys");
      if (stopped || gen !== epoca) return state();
      lib = carregada;
      marcar("conectando", "autenticacao");
      const a = await prazo(auth, "autenticacao");
      if (stopped || gen !== epoca) return state();
      if (!heartbeat)
        heartbeat = timers.setInterval(() => {
          void m.Lease.update(
            { ate: new Date(agora().getTime() + 90000) },
            { where: { id: "whatsapp", dono, ate: { [Op.gt]: agora() } } },
          )
            .then(([n]) => {
              if (!n)
                falhar(
                  Object.assign(Error("Posse perdida"), {
                    salesCode: "SESSAO_OCUPADA",
                  }),
                  "sessao",
                );
            })
            .catch((e) => falhar(e, "sessao"));
        }, 25000);
      heartbeat?.unref?.();
      marcar("conectando", "consultando_protocolo");
      let version;
      try {
        version = await prazo(
          () => resolverVersao(lib),
          "consultando_protocolo",
        );
      } catch {}
      if (stopped || gen !== epoca) return state();
      const criar =
        typeof lib.default === "function" ? lib.default : lib.makeWASocket;
      if (typeof criar !== "function")
        throw Object.assign(Error("Export inválido"), {
          salesCode: "BAILEYS_EXPORT",
        });
      marcar("conectando", "aguardando_qr");
      socket = criar({
        auth: a,
        logger: pino({ level: "silent" }),
        // Baileys 7.0.0-rc: o perfil Web evita a combinação Desktop/DARWIN
        // incompatível com o handshake Web (428 antes do QR). Histórico continua habilitado.
        browser: lib.Browsers.macOS("Chrome"),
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
      watchdog = timers.setTimeout(() => {
        if (gen === epoca && status === "conectando")
          falhar(
            Object.assign(Error("QR não recebido"), { salesCode: "PRAZO_QR" }),
            "aguardando_qr",
          );
      }, prazoConexaoMs);
      watchdog?.unref?.();
      atual.ev.on("creds.update", (u) =>
        executar(async () => {
          if (gen === epoca) {
            Object.assign(a.creds, u);
            await salvar("creds", "principal", a.creds);
          }
        }, "auth"),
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
            const img = await QRCode.toDataURL(u.qr);
            if (gen !== epoca) return;
            qr = img;
            timers.clearTimeout(watchdog);
            ultimaFalha = null;
            marcar("qr", "qr_disponivel");
            diagnostico("whatsapp_qr_disponivel");
          }
          if (u.connection === "open") {
            timers.clearTimeout(watchdog);
            qr = null;
            tentativa = 0;
            ultimaFalha = null;
            numero = normalizarJid(atual.user?.id)?.split("@")[0] || null;
            marcar("conectado", "conectado");
            diagnostico("whatsapp_conectado");
          }
          if (u.connection === "close") {
            timers.clearTimeout(watchdog);
            qr = null;
            socket = null;
            const code = Number(
              u.lastDisconnect?.error?.output?.statusCode || 0,
            );
            diagnostico("whatsapp_desconectado", { codigo: code });
            if (code === 401 || code === lib.DisconnectReason?.loggedOut) {
              fecharLocal();
              await m.Auth.destroy({ where: {} });
              await liberar();
              ultimaFalha = {
                codigo: "SESSAO_REVOGADA",
                mensagem:
                  "A autenticação comercial foi revogada. Clique em Conectar / gerar QR para vincular novamente.",
                data: agora().toISOString(),
              };
              marcar("novo_qr_necessario", "sessao_revogada");
              return;
            }
            if (stopped) return;
            if ([403, 440, 500].includes(code) || tentativa >= 6) {
              falhar(
                Object.assign(Error("Conexão encerrada"), {
                  salesCode: "WHATSAPP_" + code,
                  publica: true,
                  message:
                    "O WhatsApp comercial encerrou a conexão (código " +
                    code +
                    "). Confira os logs e tente conectar novamente. As credenciais foram preservadas.",
                }),
                "conexao_encerrada",
              );
              return;
            }
            tentativa++;
            marcar("aguardando_reconexao", "reconectando");
            timer = timers.setTimeout(
              () => {
                timer = null;
                void conectar({ recuperando: true }).catch(() => {});
              },
              code === 515
                ? 0
                : Math.min(60000, 1000 * 2 ** Math.min(tentativa, 6)),
            );
            timer?.unref?.();
          }
        }, "controle"),
      );
      return state();
    })()
      .catch(async (e) => {
        throw falhar(e, etapa);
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
    timers.clearTimeout(watchdog);
    timers.clearInterval(heartbeat);
    heartbeat = null;
    socket?.end?.(Error("Sessão comercial encerrada localmente."));
    socket = null;
    status = "desconectado";
    etapa = "desconectado";
    atualizadoEm = agora().toISOString();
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
    ultimaFalha = null;
    marcar("desconectado", "desconectado");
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
