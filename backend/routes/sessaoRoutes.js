const express = require("express");
const router = express.Router();
const { encerrarDispositivo } = require("../controllers/acessosController");

/**
 * POST /api/sessoes/encerrar-dispositivo
 *
 * Chamado via navigator.sendBeacon() quando a última aba do dispositivo é fechada.
 * Exige JWT; UUID de dispositivo não é credencial. Beacon no mesmo domínio envia o cookie HttpOnly.
 *
 * Usa soft-close: ativo=false + encerrado_em=NOW().
 * O heartbeat pode reativar a sessão dentro de 30s (cobre navegação entre páginas).
 */
router.post(
  "/encerrar-dispositivo",
  require("../middleware/authUser").authUser,
  async (req, res) => {
    const { device_id } = req.body || {};

    if (
      !device_id ||
      typeof device_id !== "string" ||
      device_id.length < 8 ||
      device_id.length > 128
    ) {
      return res.status(400).json({ ok: false, erro: "device_id inválido" });
    }

    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : req.cookies?.pethub_token;
    const hash = require("node:crypto")
      .createHash("sha256")
      .update(token)
      .digest("hex");
    await encerrarDispositivo(device_id, hash);
    return res.json({ ok: true });
  },
);

module.exports = router;
