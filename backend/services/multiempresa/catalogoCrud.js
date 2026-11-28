"use strict";
const { Op } = require("sequelize"),
  S = require("./contexto");
function criar(Model, { nome = "descricao", grupo = false, box = false } = {}) {
  const wrap = (fn) => async (req, res) => {
    try {
      S.empresa(req);
      await fn(req, res);
    } catch (e) {
      S.resposta(res, e);
    }
  };
  const localizar = (req, t) =>
    Model.findOne({
      where: { id: req.params.id, empresa_id: S.empresa(req) },
      transaction: t,
      lock: t?.LOCK.UPDATE,
    });
  async function validar(req) {
    const b = S.limpar(req.body, Model);
    for (const k of ["fixo", "maximo", "gerente", "percentual", "desconto"])
      if (typeof b[k] === "string") {
        b[k] = b[k].trim() === "" ? null : Number(b[k].replace(",", "."));
        if (b[k] !== null && !Number.isFinite(b[k]))
          throw S.falha("Valor numérico inválido.");
      }
    for (const k of ["nome", "descricao", "name", "tipo"])
      if (typeof b[k] === "string") b[k] = b[k].trim();
    if (grupo && b.cor && !/^#[0-9a-f]{6}$/i.test(b.cor))
      throw S.falha("Cor inválida.");
    if (box && b.pets) {
      if (!Array.isArray(b.pets)) throw S.falha("Lista de pets inválida.");
      const Pet = require("../../models/Pet");
      for (const p of b.pets) await S.proprio(Pet, p?.id ?? p, S.empresa(req));
    }
    return b;
  }
  const c = {
    getAll: wrap(async (req, res) => {
      const where = { empresa_id: S.empresa(req) },
        q = String(req.query.q || req.query.search || "").trim();
      if (q) where[nome] = { [Op.like]: "%" + q + "%" };
      if (req.query.tipo && Model.rawAttributes.tipo)
        where.tipo = req.query.tipo;
      const paginado = req.query.limit != null || req.query.offset != null;
      const opts = {
        where,
        order: [[nome, "ASC"]],
        ...(paginado
          ? {
              limit: Math.max(1, Math.min(1000, Number(req.query.limit) || 50)),
              offset: Math.max(0, Number(req.query.offset) || 0),
            }
          : {}),
      };
      const rows = await Model.findAll(opts);
      let counts = new Map();
      if (grupo) {
        const Cliente = require("../../models/Cliente").Cliente,
          db = Model.sequelize;
        counts = new Map(
          (
            await Cliente.findAll({
              where: { empresa_id: S.empresa(req) },
              attributes: [
                "grupo_cliente",
                [db.fn("COUNT", db.col("id")), "qtd"],
              ],
              group: ["grupo_cliente"],
              raw: true,
            })
          ).map((x) => [x.grupo_cliente, Number(x.qtd)]),
        );
      }
      res.set("Cache-Control", "no-store");
      res.set("X-Total-Count", String(await Model.count({ where })));
      res.json(
        rows.map((r) => ({
          ...r.toJSON(),
          ...(grupo ? { quantidadeClientes: counts.get(r.nome) || 0 } : {}),
        })),
      );
    }),
    getById: wrap(async (req, res) => {
      const row = await localizar(req);
      if (!row) throw S.falha("Registro não encontrado.", 404);
      res.json(row);
    }),
    create: wrap(async (req, res) => {
      const dados = await validar(req);
      if (!dados[nome]) throw S.falha("Descrição obrigatória.");
      if (box) dados.id = require("node:crypto").randomUUID();
      const row = await Model.create({ ...dados, empresa_id: S.empresa(req) });
      res.status(201).json(row);
    }),
    update: wrap(async (req, res) => {
      const dados = await validar(req);
      await Model.sequelize.transaction(async (t) => {
        const row = await localizar(req, t);
        if (!row) throw S.falha("Registro não encontrado.", 404);
        const antigo = row.nome;
        await row.update(dados, { transaction: t });
        if (grupo && dados.nome && dados.nome !== antigo)
          await require("../../models/Cliente").Cliente.update(
            { grupo_cliente: dados.nome },
            {
              where: { empresa_id: S.empresa(req), grupo_cliente: antigo },
              transaction: t,
            },
          );
        res.json(row);
      });
    }),
    delete: wrap(async (req, res) => {
      await Model.sequelize.transaction(async (t) => {
        const row = await localizar(req, t);
        if (!row) throw S.falha("Registro não encontrado.", 404);
        if (
          grupo &&
          (await require("../../models/Cliente").Cliente.count({
            where: { empresa_id: S.empresa(req), grupo_cliente: row.nome },
            transaction: t,
          }))
        )
          throw S.falha(
            "Grupo possui clientes vinculados. Reclassifique-os antes de excluir.",
            409,
          );
        await row.destroy({ transaction: t });
        res.json({ success: true, message: "Registro excluído." });
      });
    }),
  };
  return c;
}
module.exports = { criar };
