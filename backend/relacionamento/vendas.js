"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
const campos = [
  "inicio",
  "fim",
  "cliente_id",
  "produto_id",
  "marca",
  "categoria",
  "situacao",
  "offset",
  "limite",
];
async function consultar(
  s,
  emp,
  q = {},
  { interno = false, historicoCompleto = false } = {},
) {
  V.chaves(q, campos);
  for (const k of ["marca", "categoria", "produto_id"])
    if (q[k] !== undefined) V.texto(q[k], 200);
  if (q.situacao && !["valido", "devolucao_parcial"].includes(q.situacao))
    throw V.erro("Situação de item inválida.");
  const fim = V.data(q.fim || V.hoje(s.agora())),
    inicio = V.data(
      q.inicio ||
        (historicoCompleto
          ? "1970-01-01"
          : V.hoje(new Date(+s.agora() - 90 * 86400000))),
    );
  if (
    inicio > fim ||
    (!historicoCompleto &&
      (+new Date(fim) - +new Date(inicio)) / 86400000 > 732)
  )
    throw V.erro("Informe um período de até dois anos.", 422);
  const where = {
    empresa_id: emp,
    data: {
      [Op.gte]: new Date(inicio + "T00:00:00-03:00"),
      [Op.lt]: new Date(+new Date(fim + "T00:00:00-03:00") + 86400000),
    },
    status: { [Op.in]: ["pago", "parcial"] },
  };
  if (q.cliente_id) where.clienteId = V.inteiro(q.cliente_id);
  const vendas = [];
  let cursor = 0;
  for (;;) {
    const batch = await s.ERP.Venda.findAll({
      where: { ...where, id: { [Op.gt]: cursor } },
      attributes: ["id", "clienteId", "data", "status", "itens", "totais"],
      order: [["id", "ASC"]],
      limit: 500,
      logging: false,
    });
    if (!batch.length) break;
    vendas.push(...batch);
    if (vendas.length > 20000)
      throw V.erro("Período com mais de 20 mil vendas. Refine o período.", 422);
    cursor = batch.at(-1).id;
  }
  const itensDe = (v) => {
    const a = V.json(v.itens, []);
    if (!Array.isArray(a))
      throw V.erro(
        "Estrutura histórica de itens inválida; revisão necessária.",
        409,
      );
    return a;
  };
  const cids = [...new Set(vendas.map((v) => v.clienteId).filter(Boolean))],
    clientes = new Set();
  for (let n = 0; n < cids.length; n += 500)
    for (const c of await s.ERP.Cliente.findAll({
      where: { empresa_id: emp, id: { [Op.in]: cids.slice(n, n + 500) } },
      attributes: ["id"],
      logging: false,
    }))
      clientes.add(c.id);
  const ids = [
    ...new Set(
      vendas
        .flatMap((v) =>
          itensDe(v).map((i) => String(i.produto?.id || i.produtoId || "")),
        )
        .filter(Boolean),
    ),
  ];
  const produtos = new Map();
  for (let n = 0; n < ids.length; n += 500) {
    const rows = await s.ERP.Produto.findAll({
      where: { empresa_id: emp, id: { [Op.in]: ids.slice(n, n + 500) } },
      attributes: ["id", "nome", "marca", "categoria", "tipo"].filter(
        (k) => s.ERP.Produto.rawAttributes[k],
      ),
      logging: false,
    });
    for (const p of rows) produtos.set(String(p.id), p);
  }
  const avisos = new Set(),
    out = [];
  for (const venda of vendas) {
    if (!clientes.has(venda.clienteId)) continue;
    for (const [index, i] of itensDe(venda).entries()) {
      const estado = V.norm(i.situacao || i.status || "valido");
      if (["cancelado", "estornado", "devolvido"].includes(estado)) continue;
      const pid = String(i.produto?.id || i.produtoId || ""),
        p = produtos.get(pid);
      if (!pid || !p) {
        avisos.add("Itens sem produto vinculado à empresa foram excluídos.");
        continue;
      }
      const qtd = Number(i.quantidade ?? i.qtd ?? 1),
        devolvida = Number(i.quantidadeDevolvida ?? i.quantidadeEstornada ?? 0),
        quantidade = qtd - devolvida,
        unit =
          i.valorUnitario == null && i.preco == null && i.valor == null
            ? null
            : Number(i.valorUnitario ?? i.preco ?? i.valor);
      if (
        !Number.isFinite(qtd) ||
        !Number.isFinite(quantidade) ||
        quantidade <= 0 ||
        quantidade > qtd ||
        (unit !== null && !Number.isFinite(unit)) ||
        (unit !== null && unit < 0)
      ) {
        avisos.add(
          "Itens com quantidades ou valores ambíguos foram excluídos.",
        );
        continue;
      }
      const snapshot = i.produto || {},
        marca = snapshot.marca ?? i.marca ?? p.marca ?? "",
        categoria = snapshot.categoria ?? i.categoria ?? p.categoria ?? "";
      if (
        (p.marca && !snapshot.marca && !i.marca) ||
        (p.categoria && !snapshot.categoria && !i.categoria)
      )
        avisos.add(
          "Marca/categoria sem snapshot histórico usam o cadastro atual do produto.",
        );
      let full;
      try {
        full = Number(
          i.totalFinal ??
            i.total ??
            (unit === null
              ? NaN
              : require("../../frontend/components/venda-calculos").calcularItem(
                  qtd,
                  unit,
                  i.desconto || 0,
                ).totalFinal),
        );
      } catch {
        full = NaN;
      }
      if (unit === null)
        avisos.add(
          "Itens antigos sem preço unitário registrado retornam valor_unitario nulo.",
        );
      if (!Number.isFinite(full) || full < 0) continue;
      const row = {
        venda_id: venda.id,
        cliente_id: venda.clienteId,
        produto_id: pid,
        nome: snapshot.nome || i.nome || p.nome,
        marca,
        categoria,
        tipo: snapshot.tipo || p.tipo || "produto",
        quantidade,
        valor_unitario: unit,
        valor_total: Math.round(full * (quantidade / qtd) * 100) / 100,
        data: venda.data,
        situacao_venda: venda.status,
        situacao_item: devolvida ? "devolucao_parcial" : "valido",
        item: index,
      };
      if (
        (q.produto_id && pid !== String(q.produto_id)) ||
        (q.marca && !V.norm(marca).includes(V.norm(q.marca))) ||
        (q.categoria && !V.norm(categoria).includes(V.norm(q.categoria))) ||
        (q.situacao && row.situacao_item !== q.situacao)
      )
        continue;
      out.push(row);
      if (out.length > 100000)
        throw V.erro("Refine o período: limite de itens excedido.", 422);
    }
  }
  const offset = V.inteiro(q.offset ?? 0, 0, 100000),
    limite = V.inteiro(q.limite ?? 50, 1, 200);
  return {
    quantidade: out.length,
    registros: interno ? out : out.slice(offset, offset + limite),
    mais: !interno && out.length > offset + limite,
    proximo_offset:
      !interno && out.length > offset + limite ? offset + limite : null,
    periodo: { inicio, fim },
    avisos: [
      ...avisos,
      "Valores representam itens líquidos registrados, não recebimentos financeiros.",
    ],
  };
}
module.exports = { consultar, campos };
