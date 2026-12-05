"use strict";
const V = require("./validacao");
const NOMES = [
  "consultar_itens_vendas",
  "segmentar_clientes",
  "consultar_extrato_pacote",
  "criar_campanha",
  "visualizar_campanha",
  "executar_campanha",
];
const filtros = {
    type: "object",
    additionalProperties: false,
    properties: {
      inicio: { type: "string" },
      fim: { type: "string" },
      modo: { type: "string", enum: ["E", "OU"] },
      regras: {
        type: "array",
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["campo", "valor"],
          properties: {
            campo: {
              type: "string",
              enum: require("./segmentacao").permitidos,
            },
            operador: {
              type: "string",
              enum: ["igual", "contem", "minimo", "maximo"],
            },
            valor: { type: ["string", "number", "boolean"] },
            dias: { type: "integer", minimum: 1, maximum: 732 },
          },
        },
      },
    },
  },
  id = { type: "string", maxLength: 64 },
  str = { type: "string", maxLength: 5000 };
const specs = [
  [
    "consultar_itens_vendas",
    ["vendas", "estoque", "clientes"],
    "Consulta itens líquidos de vendas pagas/parciais. Não equivale a recebimentos. Use paginação e avisos de snapshots.",
    Object.fromEntries(
      require("./vendas").campos.map((k) => [
        k,
        ["offset", "limite", "cliente_id"].includes(k)
          ? { type: "integer", minimum: k === "offset" ? 0 : 1 }
          : str,
      ]),
    ),
    [],
  ],
  [
    "segmentar_clientes",
    [
      "marketing",
      "clientes",
      "vendas",
      "estoque",
      "agenda",
      "pets",
      "planos",
      "marketing_segmentar",
    ],
    "Salva público por empresa. Não envia mensagens. Filtros documentados no catálogo.",
    {
      nome: str,
      filtros,
      segmentacao_id: id,
      offset: { type: "integer", minimum: 0 },
      limite: { type: "integer", minimum: 1, maximum: 100 },
    },
    [],
  ],
  [
    "consultar_extrato_pacote",
    ["planos", "clientes", "pets"],
    "Consulta saldo real por tipo de serviço, consumo não estornado e próximos agendamentos confirmados.",
    { contrato_id: id },
    ["contrato_id"],
  ],
  [
    "criar_campanha",
    ["marketing", "clientes", "marketing_criar"],
    "Cria somente rascunho. O gestor precisa revisar e aprovar no PetHub. Nunca há envio nesta ferramenta.",
    {
      chave: { type: "string", maxLength: 100 },
      segmentacao_id: id,
      nome: str,
      texto: str,
      imagem: str,
      data_agendada: str,
    },
    ["chave", "segmentacao_id", "nome", "texto"],
  ],
  [
    "visualizar_campanha",
    ["marketing", "clientes"],
    "Prévia e situação real da campanha. Não implica aprovação, entrega ou leitura.",
    { id },
    ["id"],
  ],
  [
    "executar_campanha",
    ["marketing", "marketing_executar"],
    "Enfileira somente versão aprovada pelo gestor no PetHub. Exige autorização OAuth explícita de execução. Repetir não duplica.",
    { id },
    ["id"],
  ],
];
function listar(ctx) {
  return specs
    .filter(([, scopes]) => scopes.every((x) => ctx.scopes.includes(x)))
    .map(([name, , description, properties, required]) => ({
      name,
      description,
      annotations: {
        readOnlyHint: [
          "consultar_itens_vendas",
          "consultar_extrato_pacote",
          "visualizar_campanha",
        ].includes(name),
        destructiveHint: false,
        idempotentHint: !["segmentar_clientes"].includes(name),
        openWorldHint: name === "executar_campanha",
      },
      inputSchema: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
    }));
}
function catalogo() {
  return {
    versao: 1,
    descricao:
      "Capacidades adicionais; não alteram os contratos v1 existentes.",
    itens_vendas: {
      campos: [
        "venda_id",
        "cliente_id",
        "produto_id",
        "nome",
        "marca",
        "categoria",
        "quantidade",
        "valor_unitario",
        "valor_total",
        "data",
        "situacao_venda",
        "situacao_item",
      ],
      filtros: require("./vendas").campos,
      relacionamentos: {
        venda_id: "vendas.id",
        cliente_id: "clientes.id",
        produto_id: "itens.id",
      },
      limites:
        "Até 20 mil vendas em dois anos; 200 itens por página. Falhas e bases maiores exigem refinar período.",
      avisos:
        "Marca/categoria sem snapshot usam cadastro atual e são identificadas. Valores não equivalem a recebimentos.",
    },
    segmentacao: {
      filtros: require("./segmentacao").permitidos,
      operadores: ["igual", "contem", "minimo", "maximo"],
      combinacao: ["E", "OU"],
      ausencia:
        "Nunca/compras interrompidas consultam todo histórico disponível até fim, com limite explícito de 20 mil vendas. dias define interrupção (padrão 60).",
      permissoes:
        "Escopos adicionais são concedidos individualmente e exigem novo consentimento. Tokens antigos continuam somente leitura.",
    },
    campanhas: {
      aprovacao:
        "Somente painel PetHub, vinculada a hash/versão/público/telefones/imagem/configuração. Editar invalida.",
      estados: ["rascunho", "aprovada", "enfileirada", "cancelada"],
      limites:
        "Até dois mil destinatários. Resultado de rede incerto bloqueia repetição automática.",
    },
  };
}
const ajv = new (require("ajv"))({ strict: false });
const validators = Object.fromEntries(
  specs.map(([nome, , , , required]) => {
    const spec = specs.find((x) => x[0] === nome);
    return [
      nome,
      ajv.compile({
        type: "object",
        properties: spec[3],
        required,
        additionalProperties: false,
      }),
    ];
  }),
);
async function executar(s, ctx, nome, args) {
  const spec = specs.find((x) => x[0] === nome);
  if (!spec || !spec[1].every((x) => ctx.scopes.includes(x)))
    throw V.erro("Ferramenta sem autorização.", 403);
  if (!validators[nome](args))
    throw V.erro("Parâmetros inválidos para esta ferramenta.");
  V.chaves(args, Object.keys(spec[3]));
  for (const k of spec[4])
    if (args[k] === undefined) throw V.erro("Parâmetro obrigatório: " + k);
  const c = { ...ctx, mcp: true };
  if (nome === "consultar_itens_vendas")
    return require("./vendas").consultar(s, ctx.empresa, args);
  if (nome === "consultar_extrato_pacote")
    return require("./extrato").consultar(
      s,
      ctx.empresa,
      V.texto(args.contrato_id, 64),
    );
  if (nome === "segmentar_clientes") {
    // Filters cannot be used to read modules absent from the OAuth grant.
    const campos = args.filtros?.regras?.map((r) => r.campo) || [];
    const requer = new Set(["marketing", "clientes"]);
    for (const campo of campos) {
      if (
        [
          "produto",
          "marca",
          "categoria",
          "nunca_comprou_produto",
          "deixou_produto",
          "compras",
          "quantidade",
          "frequencia_dias",
          "gasto",
          "ticket",
          "dias_sem_compra",
        ].includes(campo)
      ) {
        requer.add("vendas");
        requer.add("estoque");
      }
      if (/pacote|renovou|banhos_avulsos/.test(campo)) requer.add("planos");
      if (/servico|atendimento|banhos_avulsos/.test(campo))
        requer.add("agenda");
      if (["especie", "raca", "porte", "aniversario_pet_mes"].includes(campo))
        requer.add("pets");
    }
    if ([...requer].some((x) => !ctx.scopes.includes(x)))
      throw V.erro("Módulos necessários não autorizados.", 403);
    const { offset = 0, limite = 50, segmentacao_id, ...b } = args;
    if (segmentacao_id && (b.nome || b.filtros))
      throw V.erro("Use ID salvo ou nome e filtros.");
    const r = segmentacao_id
        ? await s.atualizarSegmentacao(c, V.texto(segmentacao_id, 64))
        : await s.segmentar(c, b),
      off = V.inteiro(offset, 0, 10000),
      lim = V.inteiro(limite, 1, 100);
    return {
      ...r,
      registros: r.registros.slice(off, off + lim),
      mais: r.quantidade > off + lim,
      proximo_offset: r.quantidade > off + lim ? off + lim : null,
    };
  }
  if (nome === "criar_campanha") return s.campanhas.nova(c, args);
  if (nome === "visualizar_campanha")
    return s.campanhas.visualizar(c, V.texto(args.id, 64));
  if (nome === "executar_campanha")
    return s.campanhas.executar(c, V.texto(args.id, 64));
}
module.exports = { NOMES, listar, executar, catalogo };
