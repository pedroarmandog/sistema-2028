/**
 * painelFinanceiroRoutes.js
 * Endpoints do Painel Financeiro – projeção somente leitura dos registros de origem.
 *
 * Cálculos compartilhados por painelFinanceiroDados, sem alterar registros.
 * Pendências são classificadas por vencimento; caixa usa as baixas disponíveis.
 * Datas e parâmetros são validados e o escopo vem do usuário autenticado.
 */

const express = require("express");
const router = express.Router();
const { Op, fn, col, literal } = require("sequelize");
const { authUser } = require("../middleware/authUser");

// Proteger todas as rotas do painel financeiro com autenticação de usuário
router.use(authUser);
router.use((req,res,next)=>{
 try {
  for(const [key,min,max] of [['mes',1,12],['ano',2000,2100]])if(req.query[key]!=null&&(!/^\d+$/.test(req.query[key])||Number(req.query[key])<min||Number(req.query[key])>max))return res.status(400).json({error:'Período inválido.'});
  if(req.query.periodo&&!['mensal','semanal','diario'].includes(req.query.periodo))return res.status(400).json({error:'Período inválido.'});
  for(const key of ['dataRef','data'])if(req.query[key]){const d=String(req.query[key]);contasPagar.data(d.length===7?d+'-01':d);}
  if(req.query.centro&&!['todos','todas'].includes(req.query.centro))return res.status(400).json({error:'As origens financeiras não têm centro de resultado uniforme. Esse recorte não pode ser consolidado com segurança.'});
  next();
 }catch(e){res.status(400).json({error:e.message});}
});


// ── Modelos ──────────────────────────────────────────────────────────────────
const { Venda, sequelize: seqVenda } = require("../models/Venda");
const { Agendamento } = require("../models/Agendamento");
const { MovimentoCaixa } = require("../models/MovimentoCaixa");
const contasPagar = require("../services/contasPagar");
const ContaReceber = require("../models/ContaReceber");
const leitura = require("../services/painelFinanceiroDados");
const lerPainel = emp => leitura.carregar(emp, { ERP: require("../models"), pagar: contasPagar.instancia() });

// Instância do sequelize compartilhada
const { sequelize } = require("../models/Cliente");

// ── Helpers ───────────────────────────────────────────────────────────────────
function getHojeBrasilStr() {
  return contasPagar.diaBrasil();
}

// Datas já construídas pelo calendário do painel, sem converter DATEONLY em timestamp UTC.
function diaCalendario(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ── Utilitários ───────────────────────────────────────────────────────────────

/**
 * Converte um valor numérico para número seguro (evita NaN/null).
 */
function toNum(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

/**
 * Calcula o início e fim de semana (dom–sáb) contendo a data passada.
 */
function semanaContendo(date) {
  const d = new Date(date);
  const dia = d.getDay(); // 0=dom
  const inicio = new Date(d);
  inicio.setDate(d.getDate() - dia);
  inicio.setHours(0, 0, 0, 0);
  const fim = new Date(inicio);
  fim.setDate(inicio.getDate() + 6);
  fim.setHours(23, 59, 59, 999);
  return { inicio, fim };
}

/**
 * Retorna o primeiro e último dia do mês.
 */
function limitesMes(ano, mes) {
  // mes: 1-based
  const inicio = new Date(ano, mes - 1, 1, 0, 0, 0, 0);
  const fim = new Date(ano, mes, 0, 23, 59, 59, 999);
  return { inicio, fim };
}

/**
 * Retorna o nome do dia da semana em português para uma data.
 */
function nomeDiaSemana(date) {
  const nomes = [
    "Domingo",
    "Segunda",
    "Terça",
    "Quarta",
    "Quinta",
    "Sexta",
    "Sábado",
  ];
  return nomes[new Date(date).getDay()];
}

/**
 * Formata uma data como DD/MM/YYYY.
 */
function fmtData(date) {
  const d = new Date(date);
  const dia = String(d.getDate()).padStart(2, "0");
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${d.getFullYear()}`;
}

// ── ENDPOINT 1: Resumo (Contas a Receber / a Pagar) ──────────────────────────
/**
 * GET /api/painel-financeiro/resumo
 * Retorna totais de contas a receber e a pagar agrupados por período.
 * Usado nos cards laterais do painel.
 */
router.get("/resumo", async (req, res) => {
  try {
    // CRÍTICO: Verificar empresaId antes de qualquer consulta
    if (!req.user?.empresaId) {
      console.error(
        `[GET /api/painel-financeiro/resumo] BLOQUEIO: empresaId ausente no req.user.`,
      );
      return res.status(403).json({
        error: "Acesso negado: empresa não identificada.",
        semEmpresa: true,
      });
    }

    const empresaId = Number(req.user.empresaId);
    if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return res.status(403).json({ error: "Empresa inválida." });
    const dados = await lerPainel(empresaId);
    return res.json({ ...dados.resumo(getHojeBrasilStr()), avisos: dados.avisos });
  } catch (err) {
    console.error("[painel-financeiro/resumo] Erro:", err.message);
    return res.status(err.status || 500).json({ error: "Erro ao buscar resumo financeiro" });
  }
});

// ── ENDPOINT 2: Calendário ────────────────────────────────────────────────────
/**
 * GET /api/painel-financeiro/calendario?mes=3&ano=2026
 * Retorna, para cada dia do mês, o total de entradas, saídas, saldo do dia
 * e saldo acumulado.
 */
router.get("/calendario", async (req, res) => {
  try {
    // CRÍTICO: Verificar empresaId antes de qualquer consulta
    if (!req.user?.empresaId) {
      console.error(
        `[GET /api/painel-financeiro/calendario] BLOQUEIO: empresaId ausente no req.user.`,
      );
      return res.status(403).json({
        error: "Acesso negado: empresa não identificada.",
        semEmpresa: true,
      });
    }

    const empresaId = Number(req.user.empresaId);
    if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return res.status(403).json({ error: "Empresa inválida." });
    const eW = { empresa_id: empresaId };
    const movW = { empresa_id: empresaId };
    // Validar e sanitizar parâmetros
    const hoje = new Date(getHojeBrasilStr() + "T12:00:00");
    const mes = parseInt(req.query.mes) || hoje.getMonth() + 1;
    const ano = parseInt(req.query.ano) || hoje.getFullYear();

    if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) {
      return res.status(400).json({ error: "Parâmetros inválidos" });
    }

    const { inicio: mesIni, fim: mesFim } = limitesMes(ano, mes);
    const totalDias = new Date(ano, mes, 0).getDate();

    const dados = await lerPainel(empresaId);
    const { vendasDia, agendDia, movEntDia, comprasDia, movSaiDia } = dados.serie(diaCalendario(mesIni), diaCalendario(mesFim));

    // Indexar resultados por string de data YYYY-MM-DD
    const idx = (arr) =>
      arr.reduce((m, r) => {
        const key = r.dia ? String(r.dia).slice(0, 10) : null;
        if (key) m[key] = toNum(r.total);
        return m;
      }, {});

    const idxVendas = idx(vendasDia);
    const idxAgend = idx(agendDia);
    const idxMovEnt = idx(movEntDia);
    const idxCompras = idx(comprasDia);
    const idxMovSai = idx(movSaiDia);

    // Montar array de dias com saldo acumulado
    let saldoAcumulado = dados.saldoAntes(diaCalendario(mesIni));
    const dias = [];
    for (let d = 1; d <= totalDias; d++) {
      const dataStr = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const entradas =
        (idxVendas[dataStr] || 0) +
        (idxAgend[dataStr] || 0) +
        (idxMovEnt[dataStr] || 0);
      const saidas = (idxCompras[dataStr] || 0) + (idxMovSai[dataStr] || 0);
      const saldoDia = entradas - saidas;
      saldoAcumulado += saldoDia;

      dias.push({
        dia: d,
        dataStr,
        entradas,
        saidas,
        saldo: saldoDia,
        saldoAcumulado,
      });
    }

    return res.json({ mes, ano, dias, avisos: dados.avisos });
  } catch (err) {
    console.error("[painel-financeiro/calendario] Erro:", err.message);
    return res
      .status(err.status || 500)
      .json({ error: "Erro ao buscar dados do calendário" });
  }
});

// ── ENDPOINT 3: Dados dos Gráficos ────────────────────────────────────────────
/**
 * GET /api/painel-financeiro/grafico?mes=3&ano=2026
 * Retorna séries de dados para os dois gráficos:
 *   - Saldo de contas (acumulado real) e Saldo previsto (contas a pagar futuras deduzidas)
 *   - A receber (pendentes) e A pagar (concluídas não pagas) por dia
 */
router.get("/grafico", async (req, res) => {
  try {
    // CRÍTICO: Verificar empresaId antes de qualquer consulta
    if (!req.user?.empresaId) {
      console.error(
        `[GET /api/painel-financeiro/grafico] BLOQUEIO: empresaId ausente no req.user.`,
      );
      return res.status(403).json({
        error: "Acesso negado: empresa não identificada.",
        semEmpresa: true,
      });
    }

    const empresaId = Number(req.user.empresaId);
    if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return res.status(403).json({ error: "Empresa inválida." });
    const eW = { empresa_id: empresaId };
    const movW = { empresa_id: empresaId };
    const hoje = new Date(getHojeBrasilStr() + "T12:00:00");
    const mes = parseInt(req.query.mes) || hoje.getMonth() + 1;
    const ano = parseInt(req.query.ano) || hoje.getFullYear();

    if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) {
      return res.status(400).json({ error: "Parâmetros inválidos" });
    }

    const { inicio: mesIni, fim: mesFim } = limitesMes(ano, mes);
    const totalDias = new Date(ano, mes, 0).getDate();

    const dados = await lerPainel(empresaId);
    const { vendasDia, agendDia, movEntDia, comprasDia, movSaiDia, recDia, pagDia, crPagoDia, crPendVenc } = dados.serie(diaCalendario(mesIni), diaCalendario(mesFim));

    const idx = (arr) =>
      arr.reduce((m, r) => {
        const key = r.dia ? String(r.dia).slice(0, 10) : null;
        if (key) m[key] = (m[key] || 0) + toNum(r.total);
        return m;
      }, {});

    const iV = idx(vendasDia),
      iA = idx(agendDia),
      iME = idx(movEntDia);
    const iC = idx(comprasDia),
      iMS = idx(movSaiDia);
    const iR = idx(recDia),
      iP = idx(pagDia);
    const iCRg = idx(crPagoDia),
      iCRp = idx(crPendVenc);

    const labels = [],
      saldoContas = [],
      saldoPrevisto = [],
      aReceber = [],
      aPagar = [];
    let acum = dados.saldoAntes(diaCalendario(mesIni)),
      acumPrev = acum + dados.docsReceber.filter(x => x.vencimento && x.vencimento < diaCalendario(mesIni)).reduce((n,x) => n + x.saldo / 100, 0) - dados.docsPagar.filter(x => x.vencimento && x.vencimento < diaCalendario(mesIni)).reduce((n,x) => n + x.saldo / 100, 0);

    for (let d = 1; d <= totalDias; d++) {
      const dataStr = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const label = `${String(d).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;

      // Entradas reais: vendas + agendamentos + caixa entrada + ContaReceber pagos
      const entradas =
        (iV[dataStr] || 0) +
        (iA[dataStr] || 0) +
        (iME[dataStr] || 0) +
        (iCRg[dataStr] || 0);
      const saidas = (iC[dataStr] || 0) + (iMS[dataStr] || 0);
      acum += entradas - saidas;

      // Saldo previsto considera também contas a receber pendentes e a pagar futuras
      const prevEntrada = (iR[dataStr] || 0) + (iCRp[dataStr] || 0);
      const prevSaida = iP[dataStr] || 0;
      acumPrev += entradas - saidas + prevEntrada - prevSaida;

      labels.push(label);
      saldoContas.push(parseFloat(acum.toFixed(2)));
      saldoPrevisto.push(parseFloat(acumPrev.toFixed(2)));
      // A Receber: vendas pendentes + ContaReceber pendentes + entradas reais do dia
      aReceber.push(
        parseFloat(
          ((iR[dataStr] || 0) + (iCRp[dataStr] || 0)).toFixed(2),
        ),
      );
      aPagar.push(parseFloat((iP[dataStr] || 0).toFixed(2)));
    }

    return res.json({ labels, saldoContas, saldoPrevisto, aReceber, aPagar, avisos: dados.avisos });
  } catch (err) {
    console.error("[painel-financeiro/grafico] Erro:", err.message);
    return res.status(err.status || 500).json({ error: "Erro ao buscar dados dos gráficos" });
  }
});

// ── ENDPOINT 4: Fluxo de Caixa ────────────────────────────────────────────────
/**
 * GET /api/painel-financeiro/fluxo-caixa
 * Query params:
 *   periodo    = 'mensal' | 'semanal' | 'diario'  (default: mensal)
 *   mes        = 1-12    (default: mês atual)
 *   ano        = YYYY    (default: ano atual)
 *   semana     = 0..53   (usada no período semanal; 0 = semana atual)
 *   dataRef    = 'YYYY-MM-DD' (usada no período diário)
 *
 * Retorna colunas e linhas com:
 *   SALDO INICIAL, ENTRADAS (oper, financ, outras), SAÍDAS (custo, despesa, invest, outras),
 *   SALDO DO PERÍODO, SALDO FINAL
 */
router.get("/fluxo-caixa", async (req, res) => {
  try {
    // CRÍTICO: Verificar empresaId antes de qualquer consulta
    if (!req.user?.empresaId) {
      console.error(
        `[GET /api/painel-financeiro/fluxo-caixa] BLOQUEIO: empresaId ausente no req.user.`,
      );
      return res.status(403).json({
        error: "Acesso negado: empresa não identificada.",
        semEmpresa: true,
      });
    }

    const empresaId = Number(req.user.empresaId);
    if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return res.status(403).json({ error: "Empresa inválida." });
    const eW = { empresa_id: empresaId };
    const movW = { empresa_id: empresaId };
    const hoje = new Date(getHojeBrasilStr() + "T12:00:00");
    if (req.query.dataRef) contasPagar.data(req.query.dataRef);
    if (req.query.data && req.query.data.length !== 7) contasPagar.data(req.query.data);
    const periodo = ["mensal", "semanal", "diario"].includes(req.query.periodo)
      ? req.query.periodo
      : "mensal";
    const mes = parseInt(req.query.mes) || hoje.getMonth() + 1;
    const ano = parseInt(req.query.ano) || hoje.getFullYear();

    if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) {
      return res.status(400).json({ error: "Parâmetros inválidos" });
    }

    // Determinar colunas (datas) conforme período
    let colunas = [];

    if (periodo === "mensal") {
      // Uma coluna por dia do mês
      const totalDias = new Date(ano, mes, 0).getDate();
      for (let d = 1; d <= totalDias; d++) {
        const dt = new Date(ano, mes - 1, d);
        colunas.push({
          dataStr: `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
          label: fmtData(dt),
          diaSemana: nomeDiaSemana(dt),
        });
      }
    } else if (periodo === "semanal") {
      // Semana contendo o primeiro dia do mês selecionado (ou data atual)
      const dataRef = req.query.dataRef
        ? new Date(contasPagar.data(req.query.dataRef) + "T12:00:00")
        : new Date(ano, mes - 1, 1);
      const { inicio } = semanaContendo(dataRef);
      for (let i = 0; i < 7; i++) {
        const dt = new Date(inicio);
        dt.setDate(inicio.getDate() + i);
        colunas.push({
          dataStr: diaCalendario(dt),
          label: fmtData(dt),
          diaSemana: nomeDiaSemana(dt),
        });
      }
    } else {
      // Diário: uma única coluna
      const dataRef = req.query.dataRef ? new Date(contasPagar.data(req.query.dataRef) + "T12:00:00") : hoje;
      const dt = new Date(
        dataRef.getFullYear(),
        dataRef.getMonth(),
        dataRef.getDate(),
      );
      colunas.push({
        dataStr: diaCalendario(dt),
        label: fmtData(dt),
        diaSemana: nomeDiaSemana(dt),
      });
    }

    if (colunas.length === 0) {
      return res.json({ colunas: [], linhas: {} });
    }

    const dataIni = new Date(`${colunas[0].dataStr}T00:00:00`);
    const dataFim = new Date(`${colunas[colunas.length - 1].dataStr}T23:59:59`);

    const dados = await lerPainel(empresaId);
    const { vendasDia, agendDia, movEntDia, comprasDia, movSaiDia } = dados.serie(diaCalendario(dataIni), diaCalendario(dataFim));
    const saldoBase = dados.saldoAntes(diaCalendario(dataIni));

    const idx = (arr) =>
      arr.reduce((m, r) => {
        const key = r.dia ? String(r.dia).slice(0, 10) : null;
        if (key) m[key] = toNum(r.total);
        return m;
      }, {});

    const iV = idx(vendasDia),
      iA = idx(agendDia),
      iME = idx(movEntDia);
    const iC = idx(comprasDia),
      iMS = idx(movSaiDia);

    // Construir linhas da tabela
    const linhas = {
      saldoInicial: [],
      receitasOperacionais: [],
      receitasFinanceiras: [], // sem fonte específica separada por ora (retorna zeros)
      outrasEntradas: [],
      entradas: [],
      custosOperacionais: [],
      despesasOperacionais: [],
      investimentos: [], // ainda sem fonte específica
      outrasSaidas: [],
      saidas: [],
      saldoPeriodo: [],
      saldoFinal: [],
    };

    let saldoAcum = saldoBase;

    for (const col of colunas) {
      const d = col.dataStr;

      const recOper = (iV[d] || 0) + (iA[d] || 0);
      const recFinanc = 0; // Receitas financeiras – extensívell no futuro
      const outrasEnt = iME[d] || 0;
      const totalEnt = recOper + recFinanc + outrasEnt;

      const custos = iC[d] || 0;
      const despesas = iMS[d] || 0;
      const invest = 0; // Investimentos – extensível no futuro
      const outrasSai = 0;
      const totalSai = custos + despesas + invest + outrasSai;

      const saldoPeriodo = totalEnt - totalSai;
      const saldoFinal = saldoAcum + saldoPeriodo;

      linhas.saldoInicial.push(parseFloat(saldoAcum.toFixed(2)));
      linhas.receitasOperacionais.push(parseFloat(recOper.toFixed(2)));
      linhas.receitasFinanceiras.push(null);
      linhas.outrasEntradas.push(parseFloat(outrasEnt.toFixed(2)));
      linhas.entradas.push(parseFloat(totalEnt.toFixed(2)));
      linhas.custosOperacionais.push(parseFloat(custos.toFixed(2)));
      linhas.despesasOperacionais.push(parseFloat(despesas.toFixed(2)));
      linhas.investimentos.push(null);
      linhas.outrasSaidas.push(null);
      linhas.saidas.push(parseFloat(totalSai.toFixed(2)));
      linhas.saldoPeriodo.push(parseFloat(saldoPeriodo.toFixed(2)));
      linhas.saldoFinal.push(parseFloat(saldoFinal.toFixed(2)));

      saldoAcum = saldoFinal;
    }

    return res.json({ colunas, linhas, avisos: dados.avisos });
  } catch (err) {
    console.error("[painel-financeiro/fluxo-caixa] Erro:", err.message);
    return res.status(err.status || 500).json({ error: "Erro ao buscar fluxo de caixa" });
  }
});

// ── ENDPOINT 5: Pagamentos e Recebimentos por dia ────────────────────────────
/**
 * GET /api/painel-financeiro/pagamentos-recebimentos?periodo=mensal&data=2026-05
 *
 * Recebimentos (tabela verde) por dia:
 *   - contas_receber pendentes/parciais → agrupadas por dataVencimento
 *   - contas_receber pagas             → agrupadas por dataPagamento
 *   - vendas pagas/parciais            → agrupadas por data
 *   - agendamentos concluídos          → agrupadas por dataAgendamento
 *   - movimentos_caixa entrada         → agrupadas por data
 *
 * Pagamentos (tabela vermelha) por dia:
 *   - entradas_mercadoria pendentes (concluido/pendente) → agrupadas por dataEntrada (vencimento)
 *   - entradas_mercadoria pagas                         → agrupadas por dataPagamento
 *   - movimentos_caixa saída                            → agrupadas por data
 */
router.get("/pagamentos-recebimentos", async (req, res) => {
  try {
    // CRÍTICO: Verificar empresaId antes de qualquer consulta
    if (!req.user?.empresaId) {
      console.error(
        `[GET /api/painel-financeiro/pagamentos-recebimentos] BLOQUEIO: empresaId ausente no req.user.`,
      );
      return res.status(403).json({
        error: "Acesso negado: empresa não identificada.",
        semEmpresa: true,
      });
    }

    const empresaId = Number(req.user.empresaId);
    if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return res.status(403).json({ error: "Empresa inválida." });
    const eW = { empresa_id: empresaId };
    const movW = { empresa_id: empresaId };
    const hoje = new Date(getHojeBrasilStr() + "T12:00:00");
    if (req.query.dataRef) contasPagar.data(req.query.dataRef);
    if (req.query.data && req.query.data.length !== 7) contasPagar.data(req.query.data);
    const periodo = ["mensal", "semanal", "diario"].includes(req.query.periodo)
      ? req.query.periodo
      : "mensal";

    let ano, mes;
    if (req.query.data && /^\d{4}-\d{2}(?:-\d{2})?$/.test(req.query.data)) {
      [ano, mes] = req.query.data.split("-").map(Number);
    } else {
      ano = hoje.getFullYear();
      mes = hoje.getMonth() + 1;
    }

    if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) {
      return res.status(400).json({ error: "Parâmetros inválidos" });
    }

    // Montar colunas conforme período
    let colunas = [];
    if (periodo === "mensal") {
      const totalDias = new Date(ano, mes, 0).getDate();
      for (let d = 1; d <= totalDias; d++) {
        const dt = new Date(ano, mes - 1, d);
        colunas.push({
          dataStr: `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
          label: fmtData(dt),
          diaSemana: nomeDiaSemana(dt),
        });
      }
    } else if (periodo === "semanal") {
      const dataRef = req.query.data && req.query.data.length === 10 ? new Date(contasPagar.data(req.query.data) + "T12:00:00") : new Date(ano, mes - 1, 1);
      const { inicio } = semanaContendo(dataRef);
      for (let i = 0; i < 7; i++) {
        const dt = new Date(inicio);
        dt.setDate(inicio.getDate() + i);
        colunas.push({
          dataStr: diaCalendario(dt),
          label: fmtData(dt),
          diaSemana: nomeDiaSemana(dt),
        });
      }
    } else {
      const dt = req.query.data && req.query.data.length === 10 ? new Date(contasPagar.data(req.query.data) + "T12:00:00") : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
      colunas.push({
        dataStr: diaCalendario(dt),
        label: fmtData(dt),
        diaSemana: nomeDiaSemana(dt),
      });
    }

    if (colunas.length === 0)
      return res.json({ colunas: [], recebimentos: {}, pagamentos: {} });

    const dataIni = new Date(`${colunas[0].dataStr}T00:00:00`);
    const dataFim = new Date(`${colunas[colunas.length - 1].dataStr}T23:59:59`);

    const dados = await lerPainel(empresaId);
    const serie = dados.serie(diaCalendario(dataIni), diaCalendario(dataFim));
    const { vendasDia, agendDia, movEntDia, crPendVenc, crPagoDia } = serie;
    const entPendDia = serie.pagDia, entPagoDia = serie.comprasDia, movSaiDia = serie.movSaiDia;

    const idx = (arr) =>
      arr.reduce((m, r) => {
        const key = r.dia ? String(r.dia).slice(0, 10) : null;
        if (key) m[key] = (m[key] || 0) + toNum(r.total);
        return m;
      }, {});

    const iV = idx(vendasDia);
    const iA = idx(agendDia);
    const iME = idx(movEntDia);
    const iCRp = idx(crPendVenc);
    const iCRg = idx(crPagoDia);
    const iEP = idx(entPendDia);
    const iEG = idx(entPagoDia);
    const iMS = idx(movSaiDia);

    const recebimentos = {};
    const pagamentos = {};

    for (const c of colunas) {
      const d = c.dataStr;
      // Somente recebimentos efetivos; pendências ficam na carteira.
      recebimentos[d] = parseFloat(
        (
          (iV[d] || 0) +
          (iA[d] || 0) +
          (iME[d] || 0) +
          (iCRg[d] || 0)
        ).toFixed(2),
      );
      // Somente pagamentos efetivos; vencimento não é baixa financeira.
      pagamentos[d] = parseFloat(
        ((iEG[d] || 0) + (iMS[d] || 0)).toFixed(2),
      );
    }

    return res.json({ colunas, recebimentos, pagamentos, ...dados.carteiras(colunas), avisos: dados.avisos });
  } catch (err) {
    console.error(
      "[painel-financeiro/pagamentos-recebimentos] Erro:",
      err.message,
    );
    return res
      .status(err.status || 500)
      .json({ error: "Erro ao buscar pagamentos e recebimentos" });
  }
});

module.exports = router;
