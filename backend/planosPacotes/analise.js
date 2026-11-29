"use strict";
const V = require("./validacao");
const { Op } = require("sequelize");
// Read-only projection. All records originate in the authenticated company's scope.
module.exports = async function analise(s, empresa, q = {}) {
  const rows = await s.listar(empresa, q),
    hoje = V.hoje(s.agora());
  const mesAtual = hoje.slice(0, 7);
  const mesAnterior = new Date(mesAtual + "-01T12:00:00Z");
  mesAnterior.setUTCMonth(mesAnterior.getUTCMonth() - 1);
  const anterior = mesAnterior.toISOString().slice(0, 7);
  let inicio, fim;
  if (q.graficoInicio || q.graficoFim) {
    if (!q.graficoInicio || !q.graficoFim)
      throw V.falha("Informe início e fim do gráfico.");
    inicio = V.dia(q.graficoInicio).slice(0, 7);
    fim = V.dia(q.graficoFim).slice(0, 7);
  } else {
    const meses = V.inteiro(q.meses || 6, 1, 12);
    const dt = new Date(mesAtual + "-01T12:00:00Z");
    dt.setUTCMonth(dt.getUTCMonth() - meses + 1);
    inicio = dt.toISOString().slice(0, 7);
    fim = mesAtual;
  }
  const distancia =
    (Number(fim.slice(0, 4)) - Number(inicio.slice(0, 4))) * 12 +
    Number(fim.slice(5)) -
    Number(inicio.slice(5));
  if (distancia < 0 || distancia > 119)
    throw V.falha("Selecione até 120 meses, em ordem cronológica.");
  const totais = {},
    vendidos = { [mesAtual]: 0, [anterior]: 0 },
    recebidos = { [mesAtual]: 0, [anterior]: 0 };
  const vendas = rows.length
    ? await s.ERP.Venda.findAll({
        where: {
          empresa_id: empresa,
          id: { [Op.in]: [...new Set(rows.map((c) => c.venda_id))] },
        },
        attributes: ["id", "pagamentos"],
      })
    : [];
  const pagamentosPorVenda = new Map(
    vendas.map((v) => [String(v.id), V.json(v.pagamentos, [])]),
  );
  for (const c of rows) {
    const mes = V.hoje(new Date(c.createdAt)).slice(0, 7);
    totais[mes] = (totais[mes] || 0) + 1;
    if (mes in vendidos) vendidos[mes]++;
    for (const pagamento of pagamentosPorVenda.get(String(c.venda_id)) || []) {
      if (!pagamento.data) continue;
      const m = V.hoje(new Date(pagamento.data)).slice(0, 7);
      if (m in recebidos) recebidos[m] += Number(pagamento.valor) || 0;
    }
  }
  const serie = [];
  for (let i = 0; i <= distancia; i++) {
    const d = new Date(inicio + "-01T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + i);
    const mes = d.toISOString().slice(0, 7);
    serie.push({
      mes,
      label: d
        .toLocaleDateString("pt-BR", {
          month: "short",
          year: "2-digit",
          timeZone: "UTC",
        })
        .replace(".", ""),
      total: totais[mes] || 0,
    });
  }
  const identidades = {};
  const ids = [...new Set(rows.map((c) => c.pet_id))];
  if (ids.length) {
    const pets = await s.ERP.Pet.findAll({
      where: { empresa_id: empresa, id: { [Op.in]: ids } },
      attributes: ["id", "foto_url"],
    });
    for (const p of pets) identidades[p.id] = { foto: p.foto_url || null };
  }
  const delta = (a, b) =>
    b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null;
  return {
    hoje,
    serie,
    identidades,
    comparacoes: {
      vendidosMes: delta(vendidos[mesAtual], vendidos[anterior]),
      recebidoMes: delta(recebidos[mesAtual], recebidos[anterior]),
    },
    renovacoes: rows
      .filter(
        (c) =>
          c.estado === "ativo" && V.json(c.dados).renovavel && c.fim >= hoje,
      )
      .sort((a, b) => a.fim.localeCompare(b.fim))
      .slice(0, 5)
      .map((c) => ({
        ...c,
        dias: Math.round((Date.parse(c.fim) - Date.parse(hoje)) / 86400000),
        foto: identidades[c.pet_id]?.foto || null,
      })),
  };
};
