const express = require("express"),
  { Op } = require("sequelize"),
  Produto = require("../models/Produto"),
  S = require("../services/multiempresa/contexto");
const router = express.Router();
router.use(require("../middleware/authUser").authUser);
async function buscar(req, res) {
  try {
    const where = {
      empresa_id: S.empresa(req),
      tipo: { [Op.in]: ["servico", "serviço", "Serviço", "Servico"] },
    };
    if (req.params.id) where.id = req.params.id;
    if (req.query.search)
      where.nome = {
        [Op.like]: "%" + String(req.query.search).slice(0, 120) + "%",
      };
    const rows = await Produto.findAll({
      where,
      attributes: ["id", "nome", "preco", "unidade", "tipo"],
      limit: Math.min(1000, Number(req.query.limit) || 1000),
      offset: Math.max(0, Number(req.query.offset) || 0),
      order: [["nome", "ASC"]],
    });
    if (req.params.id && !rows.length)
      return res.status(404).json({ error: "Serviço não encontrado." });
    res.json(req.params.id ? rows[0] : rows);
  } catch (e) {
    S.resposta(res, e);
  }
}
router.get("/", buscar);
router.get("/:id", buscar);
module.exports = router;
