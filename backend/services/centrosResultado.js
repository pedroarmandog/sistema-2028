"use strict";
const S = require("./multiempresa/contexto"),
  { Op } = require("sequelize"),
  B = require("./importacao/modelos"),
  P = require("../models/Produto");
const norm = (s) =>
  String(s || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
async function listar(emp, { todos = false, transaction } = {}) {
  if (!Number.isSafeInteger(Number(emp)) || Number(emp) < 1)
    throw S.falha("Empresa não identificada.", 403);
  const rows = await require("./importacao/servico").centrosDaEmpresa(
    emp,
    transaction,
  );
  return rows.filter((c) => todos || c.ativo !== false);
}
function criarRouter({
  authUser = require("../middleware/authUser").authUser,
} = {}) {
  const r = require("express").Router(),
    wrap = (fn) => async (req, res) => {
      try {
        S.empresa(req);
        await fn(req, res);
      } catch (e) {
        S.resposta(res, e);
      }
    };
  r.use(authUser);
  const achar = (req, t) =>
    B.Centro.findOne({
      where: {
        empresa_id: S.empresa(req),
        [Op.or]: [
          { slug: req.params.id },
          ...(/^\d+$/.test(req.params.id)
            ? [{ id: Number(req.params.id) }]
            : []),
        ],
      },
      transaction: t,
      lock: t?.LOCK.UPDATE,
    });
  r.get(
    "/",
    wrap(async (req, res) => {
      let rows = await listar(S.empresa(req), {
        todos: req.query.todos === "1",
      });
      const q = norm(req.query.q || req.query.search);
      if (q) rows = rows.filter((c) => norm(c.descricao).includes(q));
      res.set({
        "Cache-Control": "no-store",
        "X-Total-Count": String(rows.length),
      });
      if (req.query.limit)
        rows = rows.slice(
          Math.max(0, Number(req.query.offset) || 0),
          Math.max(0, Number(req.query.offset) || 0) +
            Math.max(1, Math.min(1000, Number(req.query.limit) || 50)),
        );
      res.json(rows);
    }),
  );
  r.get(
    "/:id",
    wrap(async (req, res) => {
      const row = await achar(req);
      if (!row) throw S.falha("Centro não encontrado.", 404);
      res.json(row);
    }),
  );
  r.post(
    "/",
    wrap(async (req, res) => {
      const descricao = String(
          req.body.descricao || req.body.display || "",
        ).trim(),
        unidade = String(
          req.body.unidade || req.body.unidadeNegocio || "",
        ).trim();
      if (!descricao || descricao.length > 256)
        throw S.falha("Descrição inválida.");
      const rows = await listar(S.empresa(req), { todos: true });
      if (rows.some((c) => norm(c.descricao) === norm(descricao)))
        throw S.falha("Centro já existe nesta empresa.", 409);
      const row = await B.Centro.create({
        empresa_id: S.empresa(req),
        descricao,
        unidade,
        slug: require("node:crypto").randomUUID(),
        ativo: true,
      });
      res.status(201).json(row);
    }),
  );
  r.put(
    "/:id",
    wrap(async (req, res) => {
      await B.sequelize.transaction(async (transaction) => {
        const row = await achar(req, transaction);
        if (!row) throw S.falha("Centro não encontrado.", 404);
        const dados = {},
          antigo = row.descricao;
        if (req.body.descricao !== undefined) {
          dados.descricao = String(req.body.descricao).trim();
          if (!dados.descricao || dados.descricao.length > 256)
            throw S.falha("Descrição inválida.");
          const rows = await B.Centro.findAll({
            where: { empresa_id: S.empresa(req) },
            transaction,
          });
          if (
            rows.some(
              (c) =>
                c.id !== row.id && norm(c.descricao) === norm(dados.descricao),
            )
          )
            throw S.falha("Centro já existe nesta empresa.", 409);
        }
        if (req.body.unidade !== undefined)
          dados.unidade = String(req.body.unidade).slice(0, 256);
        if (req.body.ativo !== undefined)
          dados.ativo = req.body.ativo === true || req.body.ativo === "true";
        await row.update(dados, { transaction });
        if (dados.descricao && dados.descricao !== antigo)
          await P.update(
            { centroResultado: dados.descricao },
            {
              where: { empresa_id: S.empresa(req), centroResultado: antigo },
              transaction,
            },
          );
        res.json(row);
      });
    }),
  );
  r.delete(
    "/:id",
    wrap(async (req, res) => {
      const row = await achar(req);
      if (!row) throw S.falha("Centro não encontrado.", 404);
      await row.update({ ativo: false });
      res.json({ success: true, removed: row });
    }),
  );
  return r;
}
async function validar(emp, valor, anterior) {
  if (valor == null || valor === "" || valor === anterior) return valor;
  const rows = await listar(emp);
  const row = rows.find((c) => norm(c.descricao) === norm(valor));
  if (!row) throw S.falha("Centro de resultado não está ativo nesta empresa.");
  return row.descricao;
}
module.exports = { listar, criarRouter, validar };
