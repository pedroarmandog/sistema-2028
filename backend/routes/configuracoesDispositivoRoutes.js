// Mesmos endpoints e formatos; preferências privadas da empresa autenticada.
const express = require("express"),
  S = require("../services/multiempresa/contexto"),
  { modelo } = require("../services/multiempresa/catalogos");
const router = express.Router();
const { authUser } = require("../middleware/authUser");
const M = modelo(require("../models").sequelize);
for (const [tipo, campo] of [
  ["impressora", "tipo"],
  ["modelo-etiqueta", "modelo"],
]) {
  const where = (req) => ({ empresa_id: S.empresa(req), tipo, chave: "atual" }),
    wrap = (fn) => async (req, res) => {
      try {
        S.empresa(req);
        await fn(req, res);
      } catch (e) {
        S.resposta(res, e);
      }
    };
  router.get(
    "/" + tipo,
    authUser,
    wrap(async (req, res) => {
      const r = await M.findOne({ where: where(req) });
      res.json(r ? { ...r.dados, updatedAt: r.updatedAt } : { [campo]: null });
    }),
  );
  router.post(
    "/" + tipo,
    authUser,
    wrap(async (req, res) => {
      const value = String(req.body?.[campo] || "").trim();
      if (!value || value.length > 255) throw S.falha("Configuração inválida.");
      const [r] = await M.findOrCreate({
        where: where(req),
        defaults: { dados: {}, ativo: true },
      });
      await r.update({
        dados: { [campo]: value, usuario: String(req.user.id) },
      });
      res.json({
        success: true,
        registro: { id: r.id, ...r.dados, updatedAt: r.updatedAt },
      });
    }),
  );
}
module.exports = router;
