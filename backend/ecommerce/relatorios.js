"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao"),
  C = require("../../frontend/components/venda-calculos");
async function relatorio(s, emp, q = {}) {
  const fim = q.fim ? new Date(V.limite(q.fim, true)) : s.agora(),
    inicio = q.inicio
      ? new Date(V.limite(q.inicio))
      : new Date(+fim - 30 * 86400000);
  if (inicio > fim || fim - inicio > 93 * 86400000)
    throw V.fail("Escolha um período de até 93 dias.");
  const where = { empresa_id: emp, createdAt: { [Op.between]: [inicio, fim] } },
    pagos = { ...where, pagamento: "pago", demo: false };
  const [
    pedidos,
    pendentes,
    concluidos,
    faturamento,
    pagosCount,
    publicados,
    semEstoque,
    rows,
    recentes,
  ] = await Promise.all([
    s.m.Pedido.count({ where }),
    s.m.Pedido.count({
      where: { ...where, estado: "aguardando", expira: { [Op.gt]: s.agora() } },
    }),
    s.m.Pedido.count({ where: { ...where, estado: "concluido" } }),
    s.m.Pedido.sum("total", { where: pagos }),
    s.m.Pedido.count({ where: pagos }),
    s.m.Publicacao.count({ where: { empresa_id: emp, ativo: true } }),
    s.m.Publicacao.count({
      where: { empresa_id: emp, ativo: true },
      include: [
        {
          model: s.ERP.Produto,
          as: "itemERP",
          attributes: [],
          required: true,
          where: {
            empresa_id: emp,
            tipo: "produto",
            estoqueAtual: { [Op.lte]: 0 },
          },
        },
      ],
    }),
    s.m.Pedido.findAll({
      where: pagos,
      attributes: ["itens", "total", "createdAt"],
      limit: 5000,
      order: [["createdAt", "DESC"]],
    }),
    s.m.Pedido.findAll({ where, limit: 8, order: [["createdAt", "DESC"]] }),
  ]);
  const produtos = new Map(),
    dias = new Map(),
    dia = (d) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(d));
  for (const p of rows) {
    const dt = dia(p.createdAt);
    dias.set(dt, (dias.get(dt) || 0) + C.centavos(p.total));
    for (const i of p.itens) {
      const r = produtos.get(i.id) || {
        id: i.id,
        nome: i.nome,
        unidade: i.unidade,
        quantidade: 0,
        total: 0,
      };
      r.quantidade =
        Math.round((r.quantidade + Number(i.quantidade)) * 1000) / 1000;
      r.total += C.centavos(i.total);
      produtos.set(i.id, r);
    }
  }
  return {
    periodo: { inicio, fim },
    pedidos,
    pendentes,
    concluidos,
    faturamento: Number(faturamento || 0),
    ticket: pagosCount
      ? Math.round((Number(faturamento) * 100) / pagosCount) / 100
      : 0,
    publicados,
    sem_estoque: semEstoque,
    ranking_limitado: pagosCount > 5000,
    mais_vendidos: [...produtos.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, 10)
      .map((p) => ({ ...p, total: p.total / 100 })),
    evolucao: [...dias]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dia, total]) => ({ dia, total: total / 100 })),
    recentes: recentes.map((p) => s.pedidoDTO(p)),
    nota: "Demonstrações não entram no faturamento. Ranking e evolução consideram até os últimos 5.000 pagamentos do período.",
  };
}
module.exports = { relatorio };
