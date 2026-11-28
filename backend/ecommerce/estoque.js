"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
// O lock de Produto é a ordem comum de serialização com o PDV. Nenhuma reserva altera o estoque físico.
function instalar(s, disponivel) {
  const M = s.ERP.Produto;
  if (M.__ecomReservas) return;
  M.__ecomReservas = true;
  async function conferir(p, o) {
    if (
      !p.changed("estoqueAtual") ||
      Number(p.estoqueAtual) >= Number(p.previous("estoqueAtual")) ||
      !(await disponivel())
    )
      return;
    if (
      !(await s.m.Publicacao.findOne({
        where: {
          empresa_id: p.empresa_id,
          produto_id: String(p.id),
          ativo: true,
        },
        attributes: ["id"],
        transaction: o.transaction,
      }))
    )
      return;
    if (!o.transaction)
      throw V.fail(
        "Movimentação de estoque com loja online exige transação.",
        409,
      );
    await M.findOne({
      where: { id: p.id, empresa_id: p.empresa_id },
      attributes: ["id"],
      transaction: o.transaction,
      lock: o.transaction.LOCK.UPDATE,
    });
    const reservado = await s.reservado(p.empresa_id, p.id, o.transaction);
    if (Number(p.estoqueAtual) < reservado)
      throw V.fail(
        "Quantidade reservada em pedidos online. Cancele ou conclua os pedidos antes de movimentar este saldo.",
        409,
      );
  }

  if (!s.m.Reserva.associations.pedido)
    s.m.Reserva.belongsTo(s.m.Pedido, {
      as: "pedido",
      foreignKey: "pedido_id",
      constraints: false,
    });
  async function protegerExclusao(p, o) {
    if (!(await disponivel())) return;
    const row = await s.m.Reserva.findOne({
      where: { produto_id: String(p.id), empresa_id: p.empresa_id },
      attributes: ["id"],
      include: [
        {
          model: s.m.Pedido,
          as: "pedido",
          required: true,
          attributes: [],
          where: {
            empresa_id: p.empresa_id,
            [Op.or]: [
              { estado: { [Op.in]: ["confirmado", "concluido"] } },
              { estado: "aguardando", expira: { [Op.gt]: s.agora() } },
            ],
          },
        },
      ],
      transaction: o.transaction,
    });
    if (row)
      throw V.fail(
        "Este item pertence a um pedido online em andamento ou concluído. Desative o item para preservar seu histórico.",
        409,
      );
  }
  M.addHook("beforeDestroy", "ecommercePedido", protegerExclusao);
  M.addHook("beforeBulkDestroy", "ecommercePedido", async (o) => {
    if (!(await disponivel())) return;
    const rows = await M.findAll({
      where: o.where,
      attributes: ["id", "empresa_id"],
      transaction: o.transaction,
    });
    for (const p of rows) await protegerExclusao(p, o);
  });
  M.addHook("beforeUpdate", "ecommerceReservas", conferir);
  M.addHook("afterUpdate", "ecommerceBusca", async (p, o) => {
    if (!["nome", "marca"].some((k) => p.changed(k)) || !(await disponivel()))
      return;
    const rows = await s.m.Publicacao.findAll({
      where: { empresa_id: p.empresa_id, produto_id: String(p.id) },
      transaction: o.transaction,
    });
    for (const r of rows)
      await r.update(
        { busca: V.normal((r.nome || p.nome) + " " + (p.marca || "")) },
        { transaction: o.transaction },
      );
  });
  M.addHook("beforeBulkUpdate", "ecommerceReservas", async (o) => {
    if (o.attributes.estoqueAtual === undefined || !(await disponivel()))
      return;
    const rows = await M.findAll({
      where: o.where,
      attributes: ["id", "empresa_id", "estoqueAtual"],
      transaction: o.transaction,
      lock: o.transaction?.LOCK.UPDATE,
    });
    for (const p of rows) {
      p.set("estoqueAtual", o.attributes.estoqueAtual);
      await conferir(p, o);
    }
  });
  // Uma venda originada na loja deve ser alterada no fluxo que mantém pedido, estoque e financeiro na mesma transação.
  const proteger = async (id, emp, o) => {
    if (o.ecommerce || !(await disponivel())) return;
    if (
      await s.m.Pedido.findOne({
        where: { venda_id: id, empresa_id: emp },
        attributes: ["id"],
        transaction: o.transaction,
      })
    )
      throw V.fail("Gerencie esta venda pelo pedido do E-commerce.", 409);
  };
  s.ERP.Venda.addHook("beforeUpdate", "ecommerceVenda", (v, o) =>
    [
      "itens",
      "totais",
      "pagamentos",
      "totalPago",
      "status",
      "estoqueProcessado",
      "empresa_id",
    ].some((k) => v.changed(k))
      ? proteger(v.id, v.empresa_id, o)
      : undefined,
  );
  s.ERP.Venda.addHook("beforeDestroy", "ecommerceVenda", (v, o) =>
    proteger(v.id, v.empresa_id, o),
  );
  for (const hook of ["beforeBulkUpdate", "beforeBulkDestroy"])
    s.ERP.Venda.addHook(hook, "ecommerceVenda", async (o) => {
      if (
        o.ecommerce ||
        (hook === "beforeBulkUpdate" &&
          ![
            "itens",
            "totais",
            "pagamentos",
            "totalPago",
            "status",
            "estoqueProcessado",
            "empresa_id",
          ].some((k) => Object.hasOwn(o.attributes, k))) ||
        !(await disponivel())
      )
        return;
      const rows = await s.ERP.Venda.findAll({
        where: o.where,
        attributes: ["id", "empresa_id"],
        transaction: o.transaction,
      });
      for (const v of rows) await proteger(v.id, v.empresa_id, o);
    });
}
module.exports = { instalar };
