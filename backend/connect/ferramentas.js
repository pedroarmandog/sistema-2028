"use strict";
const { dados } = require("./catalogo");
function listar(ctx) {
  const names = Object.values(dados)
    .filter((x) => ctx.scopes.includes(x.scope))
    .map((x) => x.nome);
  const properties = {
    conjunto: { type: "string", enum: names },
    id: { type: ["string", "integer"] },
    busca: { type: "string", maxLength: 100 },
    inicio: { type: "string", format: "date" },
    fim: { type: "string", format: "date" },
    filtros: {
      type: "object",
      maxProperties: 6,
      additionalProperties: { type: ["string", "number", "boolean"] },
    },
    campos: { type: "array", maxItems: 30, items: { type: "string" } },
    expandir: { type: "array", maxItems: 2, items: { type: "string" } },
    limite: { type: "integer", minimum: 1, maximum: 100 },
    offset: { type: "integer", minimum: 0, maximum: 10000 },
    ordenar: { type: "string" },
    direcao: { type: "string", enum: ["ASC", "DESC"] },
  };
  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  const tool = (name, description, p, required = []) => ({
    name,
    description,
    annotations,
    inputSchema: {
      type: "object",
      properties: p,
      required,
      additionalProperties: false,
    },
  });
  return [
    ...require("../relacionamento/mcp").listar(ctx),
    tool(
      "consultar_catalogo_dados",
      "Use primeiro para conhecer campos, módulos, métricas e limitações reais autorizadas. Versão 1.",
      {},
    ),
    tool(
      "consultar_dados",
      "Consulta paginada v1. Nunca aceita empresa, SQL ou campos fora do catálogo. Sem período, módulos com data usam últimos 90 dias. Retorna mais/proximo_offset para percorrer todos os registros autorizados.",
      properties,
      ["conjunto"],
    ),
    tool(
      "gerar_consulta_analitica",
      "Agrega no banco os dados de UM conjunto autorizado: contagem, soma, média, mínimo ou máximo de campos permitidos. Não presume lucro. Para cruzar módulos consulte os IDs/relacionamentos do catálogo e combine resultados, respeitando todas as páginas.",
      {
        ...properties,
        dimensoes: { type: "array", maxItems: 2, items: { type: "string" } },
        metrica: {
          type: "string",
          enum: ["contagem", "soma", "media", "minimo", "maximo"],
        },
        campo: { type: "string" },
      },
      ["conjunto"],
    ),
    ...names.map((n) => {
      const p = { ...properties };
      delete p.conjunto;
      return tool(
        "consultar_" + n,
        `Consulta de ${n} v1. Dados reais e campos mínimos, isolados por empresa. Retorna paginação. Use o catálogo para filtros e relacionamentos disponíveis.`,
        p,
      );
    }),
  ];
}
module.exports = { listar };
