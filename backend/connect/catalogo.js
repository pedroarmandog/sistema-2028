"use strict";
// Projeções explícitas: não retornam contatos, endereços, prontuários, arquivos, tokens ou JSON livre.
const dados = {};
function add(nome, tabela, scope, fields, options = {}) {
  dados[nome] = {
    nome,
    tabela,
    scope,
    fields: fields.split(" "),
    tenant: "empresa_id",
    ...options,
  };
}
add(
  "clientes",
  "Clientes",
  "clientes",
  "id nome ativo data_nascimento grupo_cliente createdAt",
  { nomeCampo: "nome" },
);
add(
  "pets",
  "pets",
  "pets",
  "id nome cliente_id raca genero porte data_nascimento ativo",
  { nomeCampo: "nome", relacoes: { cliente_id: "clientes" } },
);
add("grupos_clientes", "grupos_clientes", "clientes", "id nome descricao cor", {
  nomeCampo: "nome",
});
add(
  "produtos",
  "itens",
  "estoque",
  "id codigo nome tipo categoria centroResultado marca unidade preco estoqueAtual estoqueMinimo ativo",
  { nomeCampo: "nome", numeros: ["preco", "estoqueAtual", "estoqueMinimo"] },
);
add(
  "planos",
  "pacotes_plano",
  "planos",
  "id nome descricao valor validade renovavel ativo",
  { nomeCampo: "nome", numeros: ["valor"], internos: ["dados"] },
);
add(
  "contratos",
  "pacotes_contrato",
  "planos",
  "id cliente_id pet_id plano_id anterior_id inicio fim estado valor venda_id receber_id createdAt",
  {
    data: "inicio",
    numeros: ["valor"],
    internos: ["dados"],
    relacoes: { cliente_id: "clientes", pet_id: "pets", plano_id: "planos" },
  },
);
add(
  "consumos_planos",
  "pacotes_consumo",
  "planos",
  "id contrato_id atendimento_id agendamento_id servico_id quantidade saldo_apos profissional estornado createdAt",
  {
    data: "createdAt",
    numeros: ["quantidade"],
    relacoes: { contrato_id: "contratos", agendamento_id: "agendamentos" },
  },
);
add(
  "relatorios_atendimento",
  "pacotes_atendimento",
  "planos",
  "id agendamento_id cliente_id pet_id chegada saida estado",
  {
    data: "chegada",
    relacoes: {
      cliente_id: "clientes",
      pet_id: "pets",
      agendamento_id: "agendamentos",
    },
  },
);
add(
  "historico_planos",
  "pacotes_evento",
  "planos",
  "id referencia acao createdAt",
  { data: "createdAt" },
);
add(
  "agendamentos",
  "agendamentos",
  "agenda",
  "id petId dataAgendamento horario servico profissional valor totalPago status taxidog",
  {
    data: "dataAgendamento",
    numeros: ["valor", "totalPago"],
    relacoes: { petId: "pets" },
  },
);
add(
  "vendas",
  "vendas",
  "vendas",
  "id data clienteId profissionalId totalPago status",
  {
    data: "data",
    numeros: ["totalPago"],
    internos: ["itens", "totais"],
    relacoes: { clienteId: "clientes" },
  },
);
add(
  "orcamentos",
  "orcamentos",
  "orcamentos",
  "id clienteId cliente status data createdAt",
  {
    data: "data",
    internos: ["itens", "totais"],
    relacoes: { clienteId: "clientes" },
  },
);
add(
  "receber",
  "contas_receber",
  "financeiro",
  "id clienteId descricao valor valorPago dataEmissao dataVencimento dataPagamento formaPagamento status parcelas parcelaNumero",
  {
    data: "dataVencimento",
    numeros: ["valor", "valorPago"],
    relacoes: { clienteId: "clientes" },
  },
);
add(
  "compras",
  "entradas_mercadoria",
  "compras",
  "id fornecedor numero dataEmissao dataEntrada valorTotal totalProdutos desconto situacao centroResultado categoriaFinanceira dataPagamento",
  { data: "dataEntrada", numeros: ["valorTotal", "totalProdutos", "desconto"] },
);
add(
  "fornecedores",
  "fornecedores",
  "fornecedores",
  "id nome razaoSocial nomeFantasia ativo",
  { nomeCampo: "nome" },
);
add(
  "caixas",
  "caixas",
  "caixa",
  "id numero aberto dataAbertura dataFechamento saldoInicial saldoFinal",
  { data: "dataAbertura", numeros: ["saldoInicial", "saldoFinal"] },
);
add(
  "movimentos_caixa",
  "movimentos_caixa",
  "caixa",
  "id tipo valor data caixaId",
  { data: "data", numeros: ["valor"], relacoes: { caixaId: "caixas" } },
);
add("campanhas", "campanhas", "marketing", "id nome status createdAt", {
  tenant: "empresaId",
  nomeCampo: "nome",
  data: "createdAt",
});
add(
  "envios",
  "envios_agendados",
  "marketing",
  "id status dataAgendada dataEnvio tentativas",
  { tenant: "empresaId", data: "dataAgendada" },
);
add("logs_envio", "logs_envio", "marketing", "id status createdAt", {
  tenant: "empresaId",
  data: "createdAt",
});
add(
  "lembretes",
  "mensagens_automaticas",
  "marketing",
  "id tipo titulo ativo createdAt",
  { tenant: "empresaId", data: "createdAt" },
);
add(
  "lembretes_produtos",
  "produto_lembrete_recorrente",
  "marketing",
  "id cliente_id produto_id produto_nome ativo status data_proximo_disparo createdAt",
  { data: "data_proximo_disparo" },
);
add(
  "pedidos_ecommerce",
  "ecom_pedido",
  "ecommerce",
  "id estado pagamento entrega total desconto frete createdAt venda_id receber_id",
  { data: "createdAt", numeros: ["total", "desconto", "frete"] },
);
add(
  "catalogo_ecommerce",
  "ecom_publicacao",
  "ecommerce",
  "id produto_id nome canal ativo preco promocao destaque",
  { nomeCampo: "nome", numeros: ["preco", "promocao"] },
);
add(
  "fiscal",
  "notas_fiscais",
  "fiscal",
  "id tipo numero serie status data_emissao valor_total venda_id agendamento_id",
  { data: "data_emissao", numeros: ["valor_total"] },
);
add(
  "vacinas",
  "cliente_portal_vacinas",
  "pets",
  "id pet_id nome data_aplicacao proxima_dose validade origem removida_em",
  { data: "data_aplicacao", relacoes: { pet_id: "pets" } },
);
add(
  "solicitacoes_app",
  "cliente_portal_solicitacoes",
  "agenda",
  "id pet_id estado data hora servico_nome createdAt",
  { data: "createdAt", relacoes: { pet_id: "pets" } },
);
add(
  "pagar",
  "entradas_mercadoria",
  "financeiro",
  "id fornecedor numero dataEmissao dataEntrada valorTotal situacao dataPagamento centroResultado categoriaFinanceira",
  {
    data: "dataEntrada",
    numeros: ["valorTotal"],
    internos: ["pagamentos", "valorTotal", "situacao", "dataEntrada"],
  },
);
add(
  "centros_resultado",
  "centros_resultado_empresa",
  "financeiro",
  "id slug descricao unidade ativo",
  { nomeCampo: "descricao" },
);
add("profissionais", "profissionais", "agenda", "id codigo nome ativo", {
  nomeCampo: "nome",
});
module.exports = { dados };
