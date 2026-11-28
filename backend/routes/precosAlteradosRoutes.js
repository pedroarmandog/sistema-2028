const router = require("express").Router();
router.use(require("../middleware/authUser").authUser);
// Endpoint compatível com frontend: buscar produtos com preço alterado
router.get("/", async (req, res) => {
  try {
    const Produto = require("../models/Produto");
    const { Op } = require("sequelize");
    const { start, end } = req.query; // expected YYYY-MM-DD

    const where = {
      empresa_id: require("../services/multiempresa/contexto").empresa(req),
    };
    if (start && end) {
      // include full end day
      const startDate = new Date(start);
      const endDate = new Date(end + "T23:59:59");
      where.ultimoPrecoAlterado = { [Op.between]: [startDate, endDate] };
    } else if (start) {
      where.ultimoPrecoAlterado = { [Op.gte]: new Date(start) };
    } else if (end) {
      where.ultimoPrecoAlterado = { [Op.lte]: new Date(end + "T23:59:59") };
    } else {
      // sem filtros, retornar vazio para evitar listagem completa
      return res.json([]);
    }

    const produtos = await Produto.findAll({
      where,
      order: [["ultimoPrecoAlterado", "DESC"]],
      limit: 1000,
    });

    // map to lightweight response
    const out = produtos.map((p) => ({
      id: p.id,
      codigo: p.codigo,
      nome: p.nome,
      estoque: p.estoqueAtual,
      ultimoPrecoAlterado: p.ultimoPrecoAlterado,
    }));
    res.json(out);
  } catch (err) {
    console.error("Erro /api/editar-produto", err);
    res
      .status(500)
      .json({ error: "Erro interno buscando produtos com preços alterados" });
  }
});

module.exports = router;
