const express = require("express");
const router = express.Router();
const comissaoController = require("../controllers/comissaoController");
const { authUser } = require("../middleware/authUser");

router.use(authUser);

router.get("/por-perfil", comissaoController.porPerfil);
router.get("/calcular", comissaoController.calcular);
router.get("/", comissaoController.getAll);
router.get("/perfil/:id/profissionais", async (req, res) => {
  try {
    res.json(
      await require("../services/comissoes")
        .criar(require("../models"))
        .listar(req.user.empresaId, req.params.id),
    );
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Erro ao consultar vínculos." });
  }
});
router.put("/perfil/:id/profissionais", async (req, res) => {
  try {
    res.json(
      await require("../services/comissoes")
        .criar(require("../models"))
        .vincular(req.user.empresaId, req.params.id, req.body.regras),
    );
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Erro ao salvar vínculos." });
  }
});
router.get("/:id", comissaoController.getById);
router.post("/", comissaoController.create);
router.put("/:id", comissaoController.update);
router.delete("/:id", comissaoController.delete);

module.exports = router;
