"use strict";
const { Op, fn, col, QueryTypes } = require("sequelize"),
  V = require("./seguranca"),
  { dados } = require("./catalogo");
function criar(db) {
  const schemas = new Map();
  async function estrutura(d) {
    const old = schemas.get(d.tabela);
    if (old && old.expira > Date.now()) return old.campos;
    let s;
    try {
      s = await db.getQueryInterface().describeTable(d.tabela);
    } catch {
      throw V.erro(
        "Módulo sem estrutura preparada no banco.",
        503,
        "MODULE_UNAVAILABLE",
      );
    }
    if (!Object.hasOwn(s, d.tenant) || !Object.hasOwn(s, "id"))
      throw V.erro(
        "Isolamento do módulo não preparado.",
        503,
        "TENANT_SCHEMA_PENDING",
      );
    const campos = new Set(Object.keys(s));
    campos.types = s;
    schemas.set(d.tabela, { campos, expira: Date.now() + 300000 });
    return campos;
  }
  const autorizado = (ctx, d) => {
    if (!d || !ctx.scopes.includes(d.scope))
      throw V.erro("Consulta não autorizada.", 403, "INSUFFICIENT_SCOPE");
  };
  async function selecionar(d, opts) {
    let sql = db.dialect.queryGenerator.selectQuery(
      d.tabela,
      { ...opts },
      null,
    );
    // Dica fixa aplicada somente às consultas novas; não muda a sessão SQL compartilhada.
    if (db.getDialect() === "mysql")
      sql = sql.replace(/^SELECT /i, "SELECT /*+ MAX_EXECUTION_TIME(3000) */ ");
    return db.query(sql, {
      type: QueryTypes.SELECT,
      logging: false,
      retry: { max: 0 },
    });
  }
  async function catalogo(ctx) {
    const result = [];
    for (const d of Object.values(dados)) {
      if (!ctx.scopes.includes(d.scope)) continue;
      try {
        const s = await estrutura(d);
        result.push({
          conjunto: d.nome,
          modulo: d.scope,
          campos: d.fields.filter((x) => s.has(x)),
          metricas: [
            "contagem",
            ...(d.numeros || [])
              .filter((x) => s.has(x))
              .map((x) => "soma:" + x),
          ],
          relacionamentos: Object.keys(d.relacoes || {}),
          periodo: d.data || null,
        });
      } catch (e) {
        result.push({ conjunto: d.nome, disponivel: false, motivo: e.code });
      }
    }
    return {
      versao: "1",
      conjuntos: result,
      privacidade:
        "Sem documentos pessoais, contatos, prontuários ou arquivos. Campos ausentes não são inventados.",
    };
  }
  async function preparar(ctx, a) {
    V.chaves(a, [
      "conjunto",
      "id",
      "busca",
      "filtros",
      "inicio",
      "fim",
      "campos",
      "expandir",
      "limite",
      "offset",
      "ordenar",
      "direcao",
      "dimensoes",
      "metrica",
      "campo",
    ]);
    const d = dados[a.conjunto];
    autorizado(ctx, d);
    const schema = await estrutura(d),
      fields = d.fields.filter((k) => schema.has(k));
    const where = { [d.tenant]: ctx.empresa };
    if (a.id !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(a.id)))
        throw V.erro("ID inválido.");
      where.id = String(a.id);
    }
    if (a.busca) {
      if (!d.nomeCampo || String(a.busca).length > 100)
        throw V.erro("Busca indisponível ou inválida.");
      where[d.nomeCampo] = {
        [Op.like]: "%" + String(a.busca).replace(/[%_\\]/g, "") + "%",
      };
    }
    const filters = a.filtros || {};
    V.chaves(
      filters,
      fields.filter((k) => k !== d.tenant),
    );
    if (Object.keys(filters).length > 6) throw V.erro("Máximo de 6 filtros.");
    for (const [k, v] of Object.entries(filters)) {
      if (
        !["string", "number", "boolean"].includes(typeof v) ||
        String(v).length > 160
      )
        throw V.erro("Filtro inválido.");
      where[k] = v;
    }
    let periodo = null;
    if (a.inicio || a.fim || (d.data && a.id === undefined)) {
      if (!d.data || !schema.has(d.data))
        throw V.erro("Filtro de período indisponível.");
      const hoje = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
      }).format(new Date());
      const fim = a.fim || hoje,
        inicio =
          a.inicio ||
          new Date(new Date(fim + "T12:00:00Z") - 90 * 86400000)
            .toISOString()
            .slice(0, 10);
      const date = (v) =>
        /^\d{4}-\d{2}-\d{2}$/.test(v) &&
        Number.isFinite(+new Date(v + "T12:00:00Z")) &&
        new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v;
      if (
        !date(inicio) ||
        !date(fim) ||
        inicio > fim ||
        new Date(fim) - new Date(inicio) > 731 * 86400000
      )
        throw V.erro("Período inválido; máximo de 2 anos.");
      // Datas com hora usam limites explícitos de Brasília; DATEONLY preserva o calendário.
      const type = schema.types;
      const apenasDia = String(type[d.data]?.type).toUpperCase() === "DATE";
      where[d.data] = apenasDia
        ? { [Op.gte]: inicio, [Op.lte]: fim }
        : {
            [Op.gte]: new Date(inicio + "T00:00:00-03:00"),
            [Op.lt]: new Date(+new Date(fim + "T00:00:00-03:00") + 86400000),
          };
      periodo = { inicio, fim, fuso: "America/Sao_Paulo" };
    }
    return { d, schema, fields, where, periodo };
  }
  async function relacoes(ctx, d, rows, expandir = []) {
    if (
      !Array.isArray(expandir) ||
      expandir.length > 2 ||
      expandir.some((k) => !Object.hasOwn(d.relacoes || {}, k))
    )
      throw V.erro("Relacionamento inválido.");
    // Verificar propriedade também quando a relação não foi expandida: vínculos legados cruzados falham fechados.
    for (const [fk, nome] of Object.entries(d.relacoes || {})) {
      const ids = [...new Set(rows.map((x) => x[fk]).filter((v) => v != null))];
      if (!ids.length) continue;
      const target = dados[nome],
        s = await estrutura(target),
        attrs = expandir.includes(fk)
          ? target.fields.filter((x) => s.has(x))
          : ["id"];
      if (expandir.includes(fk)) autorizado(ctx, target);
      const own = await selecionar(target, {
        attributes: attrs,
        where: { [target.tenant]: ctx.empresa, id: { [Op.in]: ids } },
        limit: 100,
      });
      const map = new Map(own.map((x) => [String(x.id), x]));
      if (ids.some((id) => !map.has(String(id))))
        throw V.erro(
          "Dados com relacionamento inconsistente; revise no ERP.",
          409,
          "RELATION_UNAVAILABLE",
        );
      if (expandir.includes(fk))
        for (const row of rows) row[nome] = map.get(String(row[fk])) || null;
    }
  }
  async function consultar(ctx, a) {
    const { d, schema, fields, where, periodo } = await preparar(ctx, a),
      limite = V.inteiro(a.limite ?? 25, 1, 100),
      offset = V.inteiro(a.offset ?? 0, 0, 10000);
    const requested = a.campos || fields;
    if (
      !Array.isArray(requested) ||
      !requested.length ||
      requested.some((k) => !fields.includes(k))
    )
      throw V.erro("Campos não autorizados.");
    const order = a.ordenar || "id";
    if (
      !fields.includes(order) ||
      (a.direcao && !["ASC", "DESC"].includes(a.direcao))
    )
      throw V.erro("Ordenação inválida.");
    const hidden = d.internos || [];
    if (hidden.some((k) => !schema.has(k)))
      throw V.erro(
        "Estrutura financeira incompleta.",
        503,
        "MODULE_UNAVAILABLE",
      );
    const attrs = [
      ...new Set([
        ...requested,
        "id",
        ...Object.keys(d.relacoes || {}).filter((k) => schema.has(k)),
        ...hidden,
        ...(d.nome === "contratos" && schema.has("dados") ? ["dados"] : []),
      ]),
    ];
    let rows = await selecionar(d, {
      attributes: attrs,
      where,
      limit: limite + 1,
      offset,
      order: [[order, a.direcao || "ASC"]],
    });
    const mais = rows.length > limite;
    rows = rows.slice(0, limite);
    await relacoes(ctx, d, rows, a.expandir || []);
    const idsItens = [];
    for (const row of rows) {
      const itens = ["contratos", "planos"].includes(d.nome)
        ? V.json(row.dados, {}).itens
        : ["vendas", "orcamentos"].includes(d.nome)
          ? V.json(row.itens, [])
          : [];
      if (Array.isArray(itens))
        for (const item of itens) {
          const id = ["contratos", "planos"].includes(d.nome)
            ? item.servicoId
            : (item.produtoId ?? item.produto?.id ?? item.id);
          if (id != null && String(id).length <= 64) idsItens.push(String(id));
        }
    }
    const ids = [...new Set(idsItens)];
    if (ids.length > 200)
      throw V.erro(
        "Muitos itens relacionados; reduza o tamanho da página.",
        413,
        "RESULT_TOO_LARGE",
      );
    const produtosProprios = new Set();
    if (ids.length) {
      const own = await selecionar(dados.produtos, {
        attributes: ["id"],
        where: { empresa_id: ctx.empresa, id: { [Op.in]: ids } },
        limit: 200,
      });
      for (const p of own) produtosProprios.add(String(p.id));
    }
    rows = rows.map((row) => {
      const out = Object.fromEntries(requested.map((k) => [k, row[k]]));
      for (const fk of a.expandir || [])
        out[d.relacoes[fk]] = row[d.relacoes[fk]];
      if (d.nome === "pagar") {
        const fin = require("../services/contasPagar").financeiro(row);
        Object.assign(out, {
          vencimento: fin.vencimento,
          valorPago: fin.valorPago,
          saldoPendente: fin.saldoPendente,
          situacaoFinanceira: fin.situacaoFinanceira,
        });
      }
      if (["vendas", "orcamentos"].includes(d.nome)) {
        const total = V.json(row.totais, {}),
          items = V.json(row.itens, []);
        out.totais = Object.fromEntries(
          [
            "bruto",
            "descontoItens",
            "descontoGeral",
            "desconto",
            "acrescimo",
            "arredondamento",
            "final",
            "totalFinal",
          ]
            .filter(
              (k) =>
                typeof total[k] === "number" ||
                (typeof total[k] === "string" &&
                  Number.isFinite(Number(total[k]))),
            )
            .map((k) => [k, total[k]]),
        );
        if (!Array.isArray(items) || items.length > 200)
          throw V.erro(
            "Documento com muitos itens; consulte no ERP.",
            413,
            "RESULT_TOO_LARGE",
          );
        out.itens = items.map((x) => ({
          produto_id: produtosProprios.has(
            String(x.produtoId ?? x.produto?.id ?? x.id),
          )
            ? String(x.produtoId ?? x.produto?.id ?? x.id)
            : null,
          ...Object.fromEntries(
            [
              "nome",
              "tipo",
              "quantidade",
              "qtd",
              "valorUnitario",
              "preco",
              "total",
              "totalFinal",
              "desconto",
            ]
              .filter((k) =>
                ["string", "number", "boolean"].includes(typeof x[k]),
              )
              .map((k) => [
                k,
                typeof x[k] === "string" ? x[k].slice(0, 200) : x[k],
              ]),
          ),
        }));
      }
      if (d.nome === "planos")
        out.servicos = (V.json(row.dados, {}).itens || []).map((x) => ({
          servico_id: produtosProprios.has(String(x.servicoId))
            ? x.servicoId
            : null,
          nome: x.nome,
          quantidade: x.quantidade,
          duracao_minutos: x.duracao,
          valor_unitario: x.preco,
        }));
      if (d.nome === "contratos")
        out.servicos =
          V.json(row.dados, {}).itens?.map((x) => ({
            servico_id: produtosProprios.has(String(x.servicoId))
              ? x.servicoId
              : null,
            nome: x.nome,
            contratados: x.quantidade,
            consumidos: x.consumida,
            restantes: Number.isFinite(
              Number(x.quantidade) - Number(x.consumida),
            )
              ? Math.max(0, Number(x.quantidade) - Number(x.consumida))
              : null,
          })) || [];
      return out;
    });
    return {
      conjunto: d.nome,
      registros: rows,
      quantidade: rows.length,
      limite,
      offset,
      mais,
      proximo_offset: mais ? offset + limite : null,
      periodo,
      consultado_em: new Date().toISOString(),
      moeda: "BRL",
      limitacoes:
        fields.length < d.fields.length
          ? ["Campos não disponíveis nesta versão do banco foram omitidos."]
          : [],
    };
  }
  async function analisar(ctx, a) {
    const { d, fields, where, periodo } = await preparar(ctx, a),
      dimensions = a.dimensoes || [];
    if (
      !Array.isArray(dimensions) ||
      dimensions.length > 2 ||
      dimensions.some((k) => !fields.includes(k)) ||
      !["contagem", "soma", "media", "minimo", "maximo"].includes(
        a.metrica || "contagem",
      )
    )
      throw V.erro("Análise inválida.");
    const metrica = a.metrica || "contagem";
    if (metrica !== "contagem" && !(d.numeros || []).includes(a.campo))
      throw V.erro("Métrica não autorizada.");
    const funcs = {
      contagem: "COUNT",
      soma: "SUM",
      media: "AVG",
      minimo: "MIN",
      maximo: "MAX",
    };
    const rows = await selecionar(d, {
      attributes: [
        ...dimensions,
        [
          fn(funcs[metrica], col(metrica === "contagem" ? "id" : a.campo)),
          "resultado",
        ],
      ],
      where,
      group: dimensions.length ? dimensions : undefined,
      limit: 101,
      order: dimensions.length ? dimensions.map((k) => [k, "ASC"]) : undefined,
    });
    await relacoes(ctx, d, rows.slice(0, 100));
    return {
      conjunto: d.nome,
      metrica,
      campo: a.campo || "id",
      definicao:
        metrica === "contagem"
          ? "Quantidade de registros da empresa após os filtros."
          : `${metrica} do campo ${a.campo}; não representa lucro nem faturamento se esse campo tiver outro significado.`,
      registros: rows.slice(0, 100),
      mais: rows.length > 100,
      periodo,
      consultado_em: new Date().toISOString(),
      moeda: "BRL",
    };
  }
  return { catalogo, consultar, analisar };
}
module.exports = { criar };
