"use strict";
// Projeção SOMENTE LEITURA: mesmas origens para calendário, gráficos e fluxo.
const { Op } = require("sequelize"),
  CP = require("./contasPagar");
const json = (v, def) => {
  if (v == null || v === "") return def;
  for (let i = 0; i < 2 && typeof v === "string"; i++) {
    try {
      v = JSON.parse(v);
    } catch {
      throw Error("JSON financeiro inválido; confira o documento de origem.");
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v) !== Array.isArray(def))
    throw Error("Estrutura financeira inválida.");
  return v;
};
const cents = (v) => CP.centavos(v ?? 0);
const money = (v) => Number((v / 100).toFixed(2));
function dia(v) {
  if (!v) return null;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return CP.data(v);
  const dt = v instanceof Date ? v : new Date(v);
  if (!Number.isFinite(+dt)) throw Error("Data financeira inválida.");
  return CP.diaBrasil(dt);
}
const somar = (xs, fn) => xs.reduce((a, x) => a + fn(x), 0);
const pendente = (s) =>
  ["pendente", "parcial", "aberto", "aberta"].includes(CP.normal(s));
function resumoDocs(docs, hoje) {
  const d = new Date(hoje + "T12:00:00Z"),
    start = new Date(d);
  start.setUTCDate(d.getUTCDate() - d.getUTCDay());
  const str = (x) => x.toISOString().slice(0, 10),
    ini = str(start),
    fim = str(new Date(+start + 6 * 864e5)),
    next = str(new Date(+start + 7 * 864e5)),
    last = str(new Date(+start + 13 * 864e5)),
    mes = hoje.slice(0, 7) + "-01",
    prox = CP.meses(mes, 1),
    depois = CP.meses(mes, 2);
  const r = {
    hoje: 0,
    essaSemana: 0,
    proximaSemana: 0,
    esseMes: 0,
    proximoMes: 0,
    atrasado: 0,
    geral: 0,
  };
  for (const x of docs) {
    const v = x.saldo,
      d = x.vencimento;
    if (v <= 0) continue;
    r.geral += v;
    if (!d) continue;
    if (d === hoje) r.hoje += v;
    if (d >= ini && d <= fim) r.essaSemana += v;
    if (d >= next && d <= last) r.proximaSemana += v;
    if (d >= mes && d < prox) r.esseMes += v;
    if (d >= prox && d < depois) r.proximoMes += v;
    if (d < hoje) r.atrasado += v;
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, money(v)]));
}
function projetar({
  vendas = [],
  agendamentos = [],
  receber = [],
  pagar = [],
  movimentos = [],
  haver = [],
  contratos = [],
  pedidos = [],
  crediario = [],
}) {
  const avisos = new Set(),
    eventos = [],
    docsPagar = [],
    docsReceber = [];
  const idsVenda = new Set(vendas.map((v) => Number(v.id))),
    vinculos = new Map();
  for (const c of contratos)
    if (idsVenda.has(Number(c.venda_id)))
      vinculos.set("pacote:" + c.id, Number(c.venda_id));
  for (const p of pedidos)
    if (idsVenda.has(Number(p.venda_id)))
      vinculos.set("ecommerce:" + p.id, Number(p.venda_id));
  const vendasEspelho = new Set(vinculos.values()),
    agendaEspelho = new Set(
      vendas
        .filter((v) => !CP.cancelado(v.status))
        .map((v) =>
          Number(
            json(v.totais, {}).agendamentoId ||
              json(v.totais, {}).agendamento_id,
          ),
        )
        .filter(Boolean),
    );
  const evento = (data, valor, tipo, origem) => {
    if (valor === 0) return;
    if (!data) {
      avisos.add("valor_pago_sem_data");
      return;
    }
    eventos.push({ dia: dia(data), valor, tipo, origem });
  };
  function pagamentos(r, original, origem) {
    const ps = json(r.pagamentos, []);
    if (!Array.isArray(ps)) throw Error("Pagamentos inválidos.");
    const out = [];
    if (ps.length) {
      for (const p of ps) {
        if (p.estornado || CP.cancelado(p.status)) continue;
        const forma = CP.normal(p.forma || p.tipo);
        if (["haver", "crediario", "fiado"].includes(forma)) continue;
        const data = p.data || p.timestamp || p.dataPagamento;
        if (!data) {
          avisos.add("pagamento_sem_data_usou_origem");
        }
        const e = { dia: dia(data || original), valor: cents(p.valor) };
        out.push(e);
        evento(e.dia, e.valor, "entrada", origem);
      }
    } else if (cents(r.totalPago) > 0) {
      avisos.add("pagamento_legado_sem_historico");
      const e = { dia: dia(original), valor: cents(r.totalPago) };
      out.push(e);
      evento(e.dia, e.valor, "entrada", origem);
    }
    return out;
  }
  for (const r of vendas) {
    if (CP.cancelado(r.status)) continue;
    pagamentos(r, r.data, "operacional");
    if (vendasEspelho.has(Number(r.id))) continue;
    const t = json(r.totais, {}),
      total = cents(t.totalComDesconto ?? t.totalFinal ?? t.subtotal ?? 0),
      pago = cents(r.totalPago),
      ps = json(r.pagamentos, []);
    const baixas = ps
      .filter((p) => !p.estornado && !CP.cancelado(p.status))
      .map((p) => ({
        dia: dia(p.data || p.timestamp || p.dataPagamento || r.data),
        valor: cents(p.valor),
      }));
    if (!baixas.length && pago > 0)
      baixas.push({ dia: dia(r.data), valor: pago });
    docsReceber.push({
      id: "venda:" + r.id,
      total,
      emissao: dia(r.data),
      vencimento: dia(r.data),
      saldo: pendente(r.status) ? Math.max(0, total - pago) : 0,
      baixas,
    });
  }
  for (const r of agendamentos)
    if (
      !agendaEspelho.has(Number(r.id)) &&
      !CP.cancelado(r.status) &&
      cents(r.totalPago) > 0
    )
      pagamentos(r, r.dataAgendamento, "operacional");
  for (const r of movimentos)
    evento(
      r.data,
      cents(r.valor),
      r.tipo === "entrada" ? "entrada" : "saida",
      r.tipo === "entrada" ? "outrasEntradas" : "despesas",
    );
  // Adiantamento é entrada no haver; o seu uso posterior na venda não é uma nova entrada.
  for (const r of haver)
    if (r.tipo === "entrada")
      evento(r.data, cents(r.valor), "entrada", "outrasEntradas");
  for (const r of pagar) {
    if (CP.cancelado(r.situacao)) continue;
    const total = cents(r.valorTotal),
      ps = json(r.pagamentos, []).filter(
        (p) =>
          p.baixaFinanceira === true ||
          (CP.normal(r.situacao) === "parcial" && p.forma && p.valor != null),
      );
    const baixas = ps.map((p) => ({
      dia: dia(p.data || r.dataPagamento),
      valor: cents(p.valor),
    }));
    if (!ps.length && CP.quitado(r.situacao) && r.dataPagamento)
      baixas.push({ dia: dia(r.dataPagamento), valor: total });
    if (!ps.length && CP.quitado(r.situacao) && !r.dataPagamento)
      avisos.add("valor_pago_sem_data");
    for (const b of baixas) evento(b.dia, b.valor, "saida", "custos");
    const pago = somar(baixas, (b) => b.valor);
    docsPagar.push({
      id: r.id,
      total,
      emissao: dia(r.dataEmissao || r.createdAt || r.dataEntrada),
      vencimento: dia(r.dataEntrada),
      saldo: CP.quitado(r.situacao) ? 0 : Math.max(0, total - pago),
      baixas,
    });
  }
  for (const r of receber) {
    if (CP.cancelado(r.status)) continue;
    const total = cents(r.valor),
      pago = cents(r.valorPago),
      baixas = [];
    if (pago > 0) {
      if (!r.dataPagamento) avisos.add("valor_pago_sem_data");
      else {
        baixas.push({ dia: dia(r.dataPagamento), valor: pago });
        avisos.add("conta_receber_sem_historico_de_baixas");
        if (!vinculos.has(r.documentoOrigem))
          evento(r.dataPagamento, pago, "entrada", "operacional");
      }
    }
    docsReceber.push({
      id: "receber:" + r.id,
      total,
      emissao: dia(r.dataEmissao || r.createdAt || r.dataVencimento),
      vencimento: dia(r.dataVencimento),
      saldo: pendente(r.status) ? Math.max(0, total - pago) : 0,
      baixas,
    });
  }
  // O crediário é uma dívida do cliente, não recebimento no ato da venda.
  // Suas baixas já são registradas em movimentos_caixa pelo fluxo existente.
  const grupos = new Map();
  for (const r of crediario) {
    const k = String(r.clienteId);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(r);
  }
  for (const rows of grupos.values()) {
    const debitos = rows
      .filter((r) => r.tipo === "debito")
      .sort(
        (a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id,
      )
      .map((r) => ({
        id: "crediario:" + r.id,
        total: cents(r.valor),
        saldo: cents(r.valor),
        emissao: dia(r.data),
        vencimento: null,
        baixas: [],
      }));
    for (const r of rows
      .filter((r) => r.tipo === "credito")
      .sort(
        (a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id,
      )) {
      let valor = cents(r.valor);
      for (const d of debitos) {
        const usado = Math.min(valor, d.saldo);
        if (usado) {
          d.baixas.push({ dia: dia(r.data), valor: usado });
          d.saldo -= usado;
          valor -= usado;
        }
        if (!valor) break;
      }
      if (valor) avisos.add("credito_crediario_sem_debito_associado");
    }
    docsReceber.push(...debitos);
    if (debitos.some((d) => d.saldo > 0))
      avisos.add("crediario_sem_vencimento_estruturado");
  }

  function saldoAntes(ate) {
    return somar(eventos, (e) =>
      e.dia < ate ? (e.tipo === "entrada" ? e.valor : -e.valor) : 0,
    );
  }
  function serie(inicio, fim) {
    const map = {
        vendasDia: [],
        agendDia: [],
        movEntDia: [],
        comprasDia: [],
        movSaiDia: [],
        recDia: [],
        pagDia: [],
        crPagoDia: [],
        crPendVenc: [],
      },
      keys = {
        operacional: "vendasDia",
        outrasEntradas: "movEntDia",
        custos: "comprasDia",
        despesas: "movSaiDia",
      },
      agg = {};
    const add = (key, d, v) => {
      if (d && d >= inicio && d <= fim) {
        agg[key] ??= {};
        agg[key][d] = (agg[key][d] || 0) + v;
      }
    };
    for (const e of eventos) add(keys[e.origem], e.dia, e.valor);
    for (const d of docsPagar) add("pagDia", d.vencimento, d.saldo);
    for (const d of docsReceber) add("recDia", d.vencimento, d.saldo);
    for (const [k, values] of Object.entries(agg))
      map[k] = Object.entries(values).map(([dia, total]) => ({
        dia,
        total: money(total),
      }));
    return map;
  }
  function carteira(docs, colunas) {
    const keys = [
        "saldoInicial",
        "novos",
        "juros",
        "descontos",
        "cancelamentos",
        "pagos",
        "saldoFinal",
      ],
      linhas = Object.fromEntries(keys.map((k) => [k, []]));
    for (const c of colunas) {
      const d = c.dataStr;
      let inicial = 0,
        novos = 0,
        pagos = 0;
      for (const doc of docs) {
        if (doc.emissao && doc.emissao < d)
          inicial +=
            doc.total -
            somar(doc.baixas, (b) => (b.dia && b.dia < d ? b.valor : 0));
        if (doc.emissao === d) novos += doc.total;
        pagos += somar(doc.baixas, (b) => (b.dia === d ? b.valor : 0));
      }
      linhas.saldoInicial.push(money(inicial));
      linhas.novos.push(money(novos));
      linhas.pagos.push(money(pagos));
      linhas.saldoFinal.push(money(inicial + novos - pagos));
      for (const k of ["juros", "descontos", "cancelamentos"])
        linhas[k].push(null);
    }
    return linhas;
  }
  return {
    avisos: [...avisos],
    docsPagar,
    docsReceber,
    eventos,
    serie,
    saldoAntes: (ate) => money(saldoAntes(ate)),
    resumo: (hoje) => ({
      pagar: resumoDocs(docsPagar, hoje),
      receber: resumoDocs(docsReceber, hoje),
    }),
    carteiras: (cols) => ({
      linhasPagamentos: carteira(docsPagar, cols),
      linhasRecebimentos: carteira(docsReceber, cols),
    }),
  };
}
async function carregar(emp, { ERP, pagar }) {
  emp = Number(emp);
  if (!Number.isSafeInteger(emp) || emp <= 0)
    throw Object.assign(Error("Empresa não identificada."), { status: 403 });
  async function ler(M, attributes, optional = false) {
    if (!M) { if (optional) return []; throw Error("Modelo financeiro obrigatório indisponível."); }
    const out = [];
    let last = null;
    for (;;) {
      let rows;
      try {
        rows = await M.findAll({
          where: {
            empresa_id: emp,
            ...(last !== null ? { id: { [Op.gt]: last } } : {}),
          },
          attributes,
          order: [["id", "ASC"]],
          limit: 500,
          raw: true,
        });
      } catch (e) {
        if (
          optional &&
          ["ER_NO_SUCH_TABLE", "SQLITE_ERROR"].includes(e.original?.code) &&
          /no such table|doesn.t exist/i.test(e.message)
        )
          return [];
        throw e;
      }
      out.push(...rows);
      if (rows.length < 500) return out;
      const next = rows.at(-1).id;
      if (next === last) throw Error("Paginação inconsistente.");
      last = next;
    }
  }
  const all = await Promise.all([
    ler(ERP.Venda, [
      "id",
      "data",
      "status",
      "totalPago",
      "totais",
      "pagamentos",
    ]),
    ler(ERP.Agendamento, [
      "id",
      "dataAgendamento",
      "status",
      "totalPago",
      "pagamentos",
    ]),
    ler(ERP.ContaReceber, [
      "id",
      "valor",
      "valorPago",
      "status",
      "dataEmissao",
      "dataVencimento",
      "dataPagamento",
      "documentoOrigem",
      "createdAt",
    ]),
    pagar.listar(emp),
    ler(ERP.MovimentoCaixa, ["id", "tipo", "valor", "data"]),
    ler(ERP.MovimentoHaver, ["id", "tipo", "valor", "data"], true),
    ler(ERP.sequelize?.models.PacotesContrato, ["id", "venda_id"], true),
    ler(ERP.sequelize?.models.EcomPedido, ["id", "venda_id"], true),
    ler(ERP.MovimentoCrediario, [
      "id",
      "clienteId",
      "tipo",
      "valor",
      "data",
      "vendaId",
    ], true),
  ]);
  return projetar(
    Object.fromEntries(
      [
        "vendas",
        "agendamentos",
        "receber",
        "pagar",
        "movimentos",
        "haver",
        "contratos",
        "pedidos",
        "crediario",
      ].map((k, i) => [k, all[i]]),
    ),
  );
}
module.exports = { carregar, projetar, resumoDocs, dia };
