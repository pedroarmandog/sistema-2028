"use strict";
// Somente identificadores comerciais do ERP. Autenticação, WhatsApp e numeração fiscal não participam.
const DEFINICOES = [
  ["clientes", "Cliente"],
  ["pets", "Pet", { campo: "cliente_id", pai: "Cliente", direto: true }],
  ["itens", "Produto"],
  ["fornecedores", "Fornecedor"],
  ["profissionais", "Profissional"],
  ["vendas", "Venda", { campo: "clienteId", pai: "Cliente", direto: true }],
  ["agendamentos", "Agendamento", { campo: "petId", pai: "Pet", direto: true }],
  [
    "orcamentos",
    "Orcamento",
    { campo: "clienteId", pai: "Cliente", direto: true },
  ],
  // Contas a pagar são os mesmos documentos da entrada de mercadoria, não um cadastro duplicado.
  ["entradas", "Entrada"],
  ["saidas", "Saida"],
  [
    "contas_receber",
    "ContaReceber",
    { campo: "clienteId", pai: "Cliente", direto: true },
  ],
  ["caixas", "Caixa"],
  ["haver", "MovimentoHaver"],
  ["crediario", "MovimentoCrediario"],
  ["perfis_comissao", "PerfilComissao"],
  ["comissoes", "Comissao"],
  ["movimentos_caixa", "MovimentoCaixa", { campo: "caixaId", pai: "Caixa" }],
  [
    "pagamentos_caixa",
    "PagamentoCaixa",
    { campo: "cliente_id", pai: "Cliente" },
  ],
  ["estoque", "HistoricoEstoque", { campo: "produtoId", pai: "Produto" }],
];
function catalogo(models) {
  return DEFINICOES.flatMap(([categoria, nome, vinculo]) => {
    const Model = models[nome] || models.sequelize?.models[nome];
    if (!Model?.rawAttributes?.id) return [];
    if (!vinculo && !Model.rawAttributes.empresa_id) return [];
    const Parent =
      vinculo && (models[vinculo.pai] || models.sequelize?.models[vinculo.pai]);
    if (vinculo && !Parent) return [];
    return [{ categoria, nome, Model, vinculo, Parent }];
  });
}
module.exports = { DEFINICOES, catalogo };
