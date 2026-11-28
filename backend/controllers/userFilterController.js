const { UserFilter } = require("../models"),
  S = require("../services/multiempresa/contexto");
async function getFilters(req, res) {
  try {
    S.empresa(req);
    const pagina = String(req.query.pagina || "").slice(0, 120);
    if (!pagina) throw S.falha("Parâmetro pagina é obrigatório");
    const r = await UserFilter.findOne({
      where: { empresa_id: S.empresa(req), usuarioId: req.user.id, pagina },
      order: [["updatedAt", "DESC"]],
    });
    res
      .set("Cache-Control", "no-store")
      .json({ filtros: r?.filtros || {}, usuarioId: req.user.id, pagina });
  } catch (e) {
    S.resposta(res, e);
  }
}
async function saveFilters(req, res) {
  try {
    S.empresa(req);
    const pagina = String(req.body.pagina || "").slice(0, 120);
    if (!pagina || !req.body.filtros)
      throw S.falha("Página e filtros obrigatórios.");
    const where = {
      empresa_id: S.empresa(req),
      usuarioId: req.user.id,
      pagina,
    };
    const row = await UserFilter.findOne({ where });
    if (row) await row.update({ filtros: req.body.filtros });
    else await UserFilter.create({ ...where, filtros: req.body.filtros });
    res.json({ message: "Filtros salvos", filtros: req.body.filtros });
  } catch (e) {
    S.resposta(res, e);
  }
}
module.exports = { getFilters, saveFilters };
