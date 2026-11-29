"use strict";
const crypto = require("node:crypto");
const canais = new Map(),
  chave = (u, e) => String(u) + ":" + String(e);
function notificar(usuario, empresa, dados) {
  for (const enviar of canais.get(chave(usuario, empresa)) || []) enviar(dados);
}
async function abrir(req, res) {
  const ERP = require("../models"),
    auth = require("../middleware/authUser"),
    key = chave(req.user.id, req.user.empresaId);
  let versao = "",
    fechado = false,
    ocupado = false,
    timer;
  function enviar(dados) {
    if (fechado) return;
    const json = JSON.stringify(dados || {}),
      hash = crypto.createHash("sha256").update(json).digest("hex");
    if (hash === versao) return;
    versao = hash;
    res.write("id: " + hash + "\ndata: " + json + "\n\n");
  }
  function fechar() {
    if (fechado) return;
    fechado = true;
    clearInterval(timer);
    const grupo = canais.get(key);
    grupo?.delete(enviar);
    if (grupo?.size === 0) canais.delete(key);
  }
  const u = await ERP.Usuario.findByPk(req.user.id, {
    attributes: ["preferencias"],
  });
  if (!u) return res.status(404).json({ mensagem: "Usuário não encontrado." });
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  if (!canais.has(key)) canais.set(key, new Set());
  canais.get(key).add(enviar);
  res.once("close", fechar);
  res.once("error", fechar);
  enviar(u.preferencias);
  timer = setInterval(async () => {
    if (fechado || ocupado) return;
    ocupado = true;
    try {
      const ctx = await auth.validarSessao(req);
      if (chave(ctx.id, ctx.empresaId) !== key) {
        fechar();
        res.end();
        return;
      }
      const row = await ERP.Usuario.findByPk(ctx.id, {
        attributes: ["preferencias"],
      });
      if (!row) {
        fechar();
        res.end();
        return;
      }
      enviar(row.preferencias);
      res.write(": heartbeat\n\n");
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        fechar();
        res.end();
      } else res.write(": indisponivel temporariamente\n\n");
    } finally {
      ocupado = false;
    }
  }, 15000);
  timer.unref?.();
}
module.exports = { abrir, notificar };
