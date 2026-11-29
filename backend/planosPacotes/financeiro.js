"use strict";
const V = require("./validacao");
function interceptar(tipo) {
  return async (req, res, next) => {
    const s = require("./index").obter();
    if (
      !s ||
      !["PUT", "PATCH", "DELETE"].includes(req.method) ||
      !(await s.disponivel())
    )
      return next();
    const match = /^\/(\d+)(\/receber)?$/.exec(req.path);
    if (!match) return next();
    try {
      const emp = Number(req.user.empresaId);
      let c;
      if (tipo === "receber") {
        const r = await s.ERP.ContaReceber.findOne({
          where: { id: Number(match[1]), empresa_id: emp },
          attributes: ["documentoOrigem"],
        });
        if (!r?.documentoOrigem?.startsWith("pacote:")) return next();
        c = await s.proprio(s.m.Contrato, emp, r.documentoOrigem.slice(7));
        if (req.method === "PATCH" && match[2])
          return res.json(
            await s.receber(
              emp,
              c.id,
              {
                receberId: Number(match[1]),
                valor: req.body.valorRecebido,
                formaPagamento: req.body.formaPagamento,
                chave: req.get("Idempotency-Key") || req.body.chave,
              },
              req.user.id,
            ),
          );
      } else
        c = await s.m.Contrato.findOne({
          where: { empresa_id: emp, venda_id: Number(match[1]) },
        });
      if (!c) return next();
      throw V.falha(
        "Movimentação vinculada a pacote. Use Planos e Pacotes para preservar pagamentos e histórico.",
        409,
      );
    } catch (e) {
      res.status(e.status || 503).json({
        erro: e.status
          ? e.message
          : "Não foi possível conferir o vínculo financeiro.",
      });
    }
  };
}
module.exports = { interceptar };
// Adaptadores de leitura: receitas de pacote seguem a data de cada recebimento.
// As vendas convencionais conservam os critérios e os dados originais.
async function registros(emp, s = require("./index").obter()) {
  if (!s || !(await s.disponivel())) return [];
  const ids = (
    await s.m.Contrato.findAll({
      where: { empresa_id: emp },
      attributes: ["venda_id"],
    })
  ).map((c) => c.venda_id);
  if (!ids.length) return [];
  return s.ERP.Venda.findAll({
    where: { empresa_id: emp, id: { [require("sequelize").Op.in]: ids } },
    attributes: [
      "id",
      "data",
      "cliente",
      "pagamentos",
      "totalPago",
      "status",
      "totais",
    ],
    raw: true,
  });
}
async function ajustarVendas(emp, inicio, fim, atuais, s) {
  const pacotes = await registros(emp, s);
  if (!pacotes.length) return atuais;
  const ids = new Set(pacotes.map((v) => Number(v.id))),
    out = atuais.filter((v) => !ids.has(Number(v.id)));
  for (const v of pacotes) {
    if (v.status === "cancelado") continue;
    for (const p of V.json(v.pagamentos, [])) {
      const d = new Date(p.data);
      if (
        p.origem === "pacote" &&
        Number.isFinite(+d) &&
        d >= inicio &&
        d <= fim
      )
        out.push({
          ...v,
          data: d,
          pagamentos: [p],
          totalPago: Number(p.valor),
        });
    }
  }
  return out;
}
async function ajustarEntradas(emp, inicio, fim, s) {
  const pacotes = await registros(emp, s);
  let antigo = 0,
    real = 0;
  for (const v of pacotes) {
    const d = new Date(v.data);
    if (["pago", "parcial"].includes(v.status) && d >= inicio && d <= fim)
      antigo += Number(v.totalPago);
    if (v.status === "cancelado") continue;
    for (const p of V.json(v.pagamentos, [])) {
      const pg = new Date(p.data);
      if (
        p.origem === "pacote" &&
        Number.isFinite(+pg) &&
        pg >= inicio &&
        pg <= fim
      )
        real += Number(p.valor);
    }
  }
  return Number((real - antigo).toFixed(2));
}
module.exports.ajustarVendas = ajustarVendas;
module.exports.ajustarEntradas = ajustarEntradas;
async function ajustarSerie(emp, linhas, s) {
  const pacotes = await registros(emp, s);
  if (!pacotes.length) return linhas;
  const mapa = Object.fromEntries(
    linhas.map((x) => [String(x.dia).slice(0, 10), Number(x.total) || 0]),
  );
  for (const v of pacotes) {
    if (v.status === "cancelado") continue;
    const antigo = new Date(v.data).toISOString().slice(0, 10);
    if (["pago", "parcial"].includes(v.status) && Object.hasOwn(mapa, antigo))
      mapa[antigo] -= Number(v.totalPago);
    for (const p of V.json(v.pagamentos, [])) {
      const pg = new Date(p.data);
      if (p.origem === "pacote" && Number.isFinite(+pg)) {
        const dia = V.hoje(pg);
        mapa[dia] = (mapa[dia] || 0) + Number(p.valor);
      }
    }
  }
  return Object.entries(mapa).map(([dia, total]) => ({
    dia,
    total: Number(total.toFixed(2)),
  }));
}
module.exports.ajustarSerie = ajustarSerie;
async function contratos(emp, s = require("./index").obter()) {
  if (!s || !(await s.disponivel())) return { s, rows: [] };
  return {
    s,
    rows: await s.m.Contrato.findAll({
      where: { empresa_id: emp },
      attributes: ["id", "venda_id"],
    }),
  };
}
async function consultarVendas(M, emp, options, s) {
  const statuses = options.where?.status?.[require("sequelize").Op.in];
  if (
    !Array.isArray(statuses) ||
    !statuses.length ||
    !statuses.every((x) => ["pendente", "parcial"].includes(x))
  )
    return M.findAll(options);
  const c = await contratos(emp, s);
  if (!c.rows.length) return M.findAll(options);
  return M.findAll({
    ...options,
    where: {
      [require("sequelize").Op.and]: [
        options.where,
        {
          id: {
            [require("sequelize").Op.notIn]: c.rows.map((x) => x.venda_id),
          },
        },
      ],
    },
  });
}
async function consultarReceber(M, emp, options, s) {
  const c = await contratos(emp, s);
  if (!c.rows.length) return M.findAll(options);
  const { Op } = require("sequelize"),
    wherePacote = {
      empresa_id: emp,
      documentoOrigem: { [Op.in]: c.rows.map((x) => "pacote:" + x.id) },
    };
  if (options.where?.status === "pago") {
    const ids = (
      await M.findAll({ where: wherePacote, attributes: ["id"] })
    ).map((x) => x.id);
    if (!ids.length) return M.findAll(options);
    return M.findAll({
      ...options,
      where: { [Op.and]: [options.where, { id: { [Op.notIn]: ids } }] },
    });
  }
  const out = await M.findAll(options);
  if (!options.group || !options.raw) return out;
  const statuses = options.where?.status?.[Op.in];
  if (
    !Array.isArray(statuses) ||
    !statuses.every((x) => ["pendente", "parcial"].includes(x))
  )
    return out;
  const rows = await M.findAll({
    where: { [Op.and]: [options.where, wherePacote] },
    attributes: ["dataVencimento", "valorPago"],
    raw: true,
  });
  const pagos = {};
  for (const r of rows)
    pagos[r.dataVencimento] =
      (pagos[r.dataVencimento] || 0) + Number(r.valorPago);
  return out.map((r) => ({
    ...r,
    total: Number(
      (Number(r.total) - (pagos[String(r.dia).slice(0, 10)] || 0)).toFixed(2),
    ),
  }));
}
module.exports.consultarVendas = consultarVendas;
module.exports.consultarReceber = consultarReceber;
