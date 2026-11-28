"use strict";
const C = require("../../frontend/components/venda-calculos"),
  V = require("./validacao");
// Chamado somente para recebíveis vinculados a um pedido. Não altera o fluxo de recebíveis convencionais.
async function receber(s, emp, id, b, ator) {
  return s.db.transaction(async (transaction) => {
    await s.loja(emp, transaction);
    const o = { transaction, ecommerce: true };
    const p = await s.m.Pedido.findOne({
      where: { empresa_id: emp, receber_id: id },
      ...o,
      lock: transaction.LOCK.UPDATE,
    });
    if (!p || p.estado !== "confirmado")
      throw V.fail("Pedido indisponível para recebimento.", 409);
    const r = await s.ERP.ContaReceber.findOne({
      where: { empresa_id: emp, id },
      ...o,
      lock: transaction.LOCK.UPDATE,
    });
    if (!r) throw V.fail("Recebível não encontrado.", 404);
    const delta = C.centavos(b.valorRecebido),
      pago = C.centavos(r.valorPago),
      total = C.centavos(r.valor);
    if (delta <= 0 || delta + pago > total)
      throw V.fail(
        "Informe um recebimento maior que zero e limitado ao saldo.",
      );
    const valor = (pago + delta) / 100,
      status = pago + delta === total ? "pago" : "parcial",
      dia = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(s.agora());
    await r.update(
      {
        valorPago: valor,
        status,
        dataPagamento: dia,
        formaPagamento: V.txt(b.formaPagamento || p.dados.forma, 100),
      },
      o,
    );
    await p.update({ pagamento: status }, o);
    const venda = await s.ERP.Venda.findOne({
      where: { id: p.venda_id, empresa_id: emp },
      ...o,
      lock: transaction.LOCK.UPDATE,
    });
    await venda.update(
      {
        status,
        totalPago: valor,
        pagamentos: [
          ...(venda.pagamentos || []),
          {
            forma: r.formaPagamento,
            valor: delta / 100,
            origem: "ecommerce",
            data: s.agora(),
          },
        ],
      },
      o,
    );
    await s.audit(
      emp,
      ator,
      "recebimento",
      p.id,
      { valor: delta / 100, status },
      transaction,
    );
    return r;
  });
}
function interceptar() {
  return async (req, res, next) => {
    const s = require("./index").instancia();
    if (
      !s ||
      !["PUT", "PATCH", "DELETE"].includes(req.method) ||
      !(await s.disponivel())
    )
      return next();
    const match = /^\/(\d+)(\/receber)?$/.exec(req.path);
    if (!match) return next();
    try {
      const p = await s.m.Pedido.findOne({
        where: { empresa_id: req.user.empresaId, receber_id: Number(match[1]) },
        attributes: ["id"],
      });
      if (!p) return next();
      if (req.method === "PATCH" && match[2])
        return res.json(
          await receber(
            s,
            req.user.empresaId,
            Number(match[1]),
            req.body,
            req.user.id,
          ),
        );
      return res.status(409).json({
        erro: "Recebível de pedido online: use o recebimento ou o cancelamento no E-commerce para manter a integração.",
      });
    } catch (e) {
      res.status(e.status || 503).json({
        erro: e.publica
          ? e.message
          : "Não foi possível registrar o recebimento.",
      });
    }
  };
}
module.exports = { receber, interceptar };
