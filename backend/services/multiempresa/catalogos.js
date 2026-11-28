"use strict";
const { DataTypes: D, Op } = require("sequelize"),
  S = require("./contexto"),
  crypto = require("node:crypto");
function modelo(db) {
  return (
    db.models.CatalogoEmpresa ||
    db.define(
      "CatalogoEmpresa",
      {
        id: { type: D.INTEGER, primaryKey: true, autoIncrement: true },
        empresa_id: { type: D.INTEGER, allowNull: false },
        tipo: { type: D.STRING(24), allowNull: false },
        chave: { type: D.STRING(64), allowNull: false },
        dados: { type: D.JSON, allowNull: false },
        ativo: { type: D.BOOLEAN, allowNull: false, defaultValue: true },
      },
      {
        tableName: "catalogos_empresa",
        indexes: [{ unique: true, fields: ["empresa_id", "tipo", "chave"] }],
      },
    )
  );
}
const normal = (s) =>
    String(s || "")
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
  chave = (s) => crypto.createHash("sha256").update(normal(s)).digest("hex");
const tagsPadrao = Object.freeze([
  "Sociável",
  "Brincalhão",
  "Calmo",
  "Protetor",
  "Amigável",
  "Independente",
  "Dócil",
  "Ativo",
  "Carinhoso",
  "Alerta",
]);
const unidadesPadrao = Object.freeze(
  [
    { id: "padrao-un", unidade: "UN", descricao: "Unidade", pesavel: false },
    { id: "padrao-kg", unidade: "KG", descricao: "Quilograma", pesavel: true },
    { id: "padrao-g", unidade: "G", descricao: "Grama", pesavel: true },
    { id: "padrao-ml", unidade: "ml", descricao: "Mililitro", pesavel: true },
    { id: "padrao-l", unidade: "L", descricao: "Litro", pesavel: true },
  ].map((x) => Object.freeze({ ...x, slug: x.id, ativo: true, padrao: true })),
);
function criarRouter(
  tipo,
  {
    db = require("../../models/Cliente").sequelize,
    authUser = require("../../middleware/authUser").authUser,
  } = {},
) {
  const M = modelo(db),
    r = require("express").Router(),
    wrap = (fn) => async (req, res) => {
      try {
        S.empresa(req);
        await fn(req, res);
      } catch (e) {
        S.resposta(res, e);
      }
    },
    where = (req) => ({ empresa_id: S.empresa(req), tipo });
  r.use(authUser);
  const dto = (x) => ({
    ...x.dados,
    id: x.id,
    slug: String(x.id),
    ativo: x.ativo,
  });
  async function alvo(req) {
    const id = req.params.id,
      row = await M.findOne({
        where: {
          ...where(req),
          [Op.or]: [
            { chave: chave(id) },
            ...(/^\d+$/.test(id) ? [{ id: Number(id) }] : []),
          ],
        },
      });
    if (!row) throw S.falha("Registro não encontrado nesta empresa.", 404);
    return row;
  }
  function dados(req, anterior = {}) {
    const raw =
        typeof req.body === "string"
          ? { nome: req.body, tag: req.body }
          : req.body || {},
      b = { ...anterior };
    for (const k of tipo === "unidades"
      ? ["descricao", "unidade", "pesavel"]
      : tipo === "tipo-entradas"
        ? ["descricao"]
        : ["nome", "tag"])
      if (raw[k] !== undefined)
        b[k] =
          typeof raw[k] === "boolean"
            ? raw[k]
            : String(raw[k]).trim().slice(0, 256);
    const n =
      tipo === "unidades"
        ? b.unidade || b.descricao
        : tipo === "tipo-entradas"
          ? b.descricao
          : tipo === "pet-tags"
            ? b.tag
            : b.nome;
    if (!n || /[<>]/.test(n)) throw S.falha("Descrição inválida.");
    if (tipo === "unidades" && typeof b.pesavel !== "boolean")
      b.pesavel = String(b.pesavel) === "true";
    return {
      dados: b,
      chave: chave(n),
      ativo:
        raw.ativo === undefined
          ? true
          : raw.ativo === true || raw.ativo === "true",
    };
  }
  r.get(
    "/",
    wrap(async (req, res) => {
      const rows = await M.findAll({
        where: where(req),
        order: [["id", "ASC"]],
      });
      res.set("Cache-Control", "no-store");
      if (tipo === "marcas")
        return res.json(rows.filter((x) => x.ativo).map((x) => x.dados.nome));
      if (tipo === "pet-tags") {
        const custom = rows.filter((x) => x.ativo).map((x) => x.dados.tag);
        return res.json({
          success: true,
          tags: [...new Set([...tagsPadrao, ...custom])],
          padrao: tagsPadrao,
          custom,
        });
      }
      const items = rows.map(dto);
      res.json(
        tipo === "unidades"
          ? [
              ...unidadesPadrao.filter(
                (u) =>
                  !items.some((x) => normal(x.unidade) === normal(u.unidade)),
              ),
              ...items,
            ]
          : items,
      );
    }),
  );
  r.post(
    "/",
    wrap(async (req, res) => {
      const b = dados(req),
        row = await M.create({ ...where(req), ...b });
      res
        .status(201)
        .json(
          tipo === "pet-tags"
            ? { success: true, tag: row.dados.tag, jaExistia: false }
            : tipo === "marcas"
              ? { nome: row.dados.nome }
              : dto(row),
        );
    }),
  );
  r.put(
    "/:id",
    wrap(async (req, res) => {
      const row = await alvo(req);
      await row.update(dados(req, row.dados));
      res.json(dto(row));
    }),
  );
  r.delete(
    "/:id",
    wrap(async (req, res) => {
      const row = await alvo(req);
      await row.destroy();
      res.json({ success: true });
    }),
  );
  return r;
}
module.exports = {
  modelo,
  criarRouter,
  chave,
  normal,
  tagsPadrao,
  unidadesPadrao,
};
