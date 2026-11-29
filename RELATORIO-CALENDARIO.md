# Planos e Pacotes — calendário e busca normalizada

Data: 29/11/2026.

## Situação anterior

Semanal e quinzenal usavam o dia da data inicial como referência. Mensal usava o número desse dia no mês, ajustando meses curtos. Já existia a opção Dias da semana com seleção de vários dias, mas Datas personalizadas era uma área de texto em formato AAAA-MM-DD. O campo de horário e a prévia de disponibilidade também já existiam.

A busca de nomes própria de Planos e Pacotes usava LIKE sem normalização explícita, ficando dependente da collation do banco para diferenças de caixa e acentuação. Isso explica o comportamento variável em nomes equivalentes.

## Implementação

### Agenda por contratação

- Semanal/quinzenal: seleção explícita de dia da semana, com alinhamento da primeira ocorrência ao primeiro dia elegível a partir da referência escolhida. Intervalos de 7/14 dias.
- Diário: incrementos de um dia, inclusive finais de semana, respeitando quantidade e validade.
- Mensal: seleção de número do dia ou combinação de semana e dia da semana (primeira, segunda, terceira, quarta ou última). O número do dia é ajustado ao último dia do mês quando necessário. Uma regra mensal cujo dia já passou começa no próximo mês elegível.
- Dias da semana e intervalos em dias preservados.
- Calendário embutido para a primeira data possível das regras e para múltiplas datas personalizadas. Meses navegáveis, seleção por clique, remoção e indicação de datas selecionadas. Limites refletem a validade do contrato, inclusive após editá-la.
- Personalizada: quantidade derivada da seleção, datas ordenadas e validação de duplicidade/validade mantida. Horário comum ao conjunto de ocorrências.
- Prévia invalidada ao alterar os parâmetros. Uma resposta anterior que chegue depois de uma alteração não libera a confirmação; há controle de revisão do rascunho. A confirmação continua revalidando tudo no servidor.
- Nomes de cliente/pet/profissional selecionados são preservados nas reconstruções do formulário; mudar o cliente limpa o pet anterior.

As regras são escolhidas na contratação/renovação individual. O cadastro do plano continua compartilhável entre pets com dias distintos. Não foram reescritos agendamentos existentes ou iniciadas novas rotinas de envio.

O backend continua aplicando liberação, empresa autenticada, propriedade de cliente/pet/serviço, saldo, validade, capacidade, conflitos, transação e idempotência. Uma programação que não caiba no saldo ou na validade é rejeitada, sem ampliar valores ou prazos automaticamente.

Chamadores antigos que enviam semanal/mensal sem os novos campos preservam o comportamento anterior. O horário continua sendo tratado conforme o fluxo existente em Brasília.

### Busca

A rota existente `/api/planos-pacotes/busca/:tipo` reutiliza `condicaoBuscaCampos` e a normalização compartilhada. Isso trata caixa, acentos, cedilha, pontuação e espaços como variações de pesquisa, com palavras parciais. Não altera os nomes armazenados e não remove o WHERE de empresa. A pesquisa de pets mantém também o filtro de cliente. O tratamento vale para as buscas de clientes, pets, serviços e profissionais dessa rota.

Foram entregues os helpers compartilhados usados por ela, para que a atualização não deixe referências a arquivos ausentes. A busca continua limitada/paginada no servidor, sem baixar todos os clientes para filtrar no navegador.

## Arquivos

| Arquivo | Alteração |
| --- | --- |
| backend/planosPacotes/validacao.js | Novas regras de recorrência e compatibilidade com payloads anteriores |
| backend/planosPacotes/rotas.js | Normalização nas buscas existentes |
| frontend/components/planos-pacotes/gestor.js | Campos de dias/mês, calendário na contratação, contagem personalizada e invalidação de prévia |
| frontend/components/planos-pacotes/ui.js | Componente de calendário com navegação e seleção acessível por botões |
| frontend/components/planos-pacotes/estilos.css | Estilos exclusivos do calendário |
| frontend/atendimento/planos-pacotes.html | Versões dos assets do módulo |
| frontend/components/planos-pacotes/integracoes.js | Versões dos assets comuns |
| frontend/components/feature-flags.js | Versão do carregador do módulo |
| frontend/painel-admin/admin-dashboard.html | Versões dos assets comuns, sem mudar a estrutura do painel |

Também entregues, sem nova alteração nesta tarefa: `backend/services/buscaItens.js`, `frontend/components/pesquisa-normalizada.js` (dependências existentes) e `backend/planosPacotes/servico.js` (preserva a última correção de contratação em base sem estoqueProcessado).

Testes novos: `tests/planos-pacotes/recorrencia-busca.test.cjs` e `tests/planos-pacotes/recorrencia-ui.test.cjs`.

Nenhuma tabela/coluna, dependência npm, endpoint de gravação novo, autenticação, permissão ou configuração de WhatsApp foi alterada. Não há migration.

## Testes e evidências

Sete testes novos:

1. Semanal com sexta, quinzenal com segunda, diário com sábado/domingo, múltiplos dias por semana e compatibilidade sem regra nova. Rejeição de dias/validade inválidos.
2. Mensal em dia 31, primeira/última sexta e adiamento para o próximo mês elegível. Datas personalizadas ordenadas e regras inválidas rejeitadas.
3. API em três empresas, com nomes idênticos acentuados em cada tenant: pesquisas por `JOÃO`, `joao`, `GONÇALVES`, `goncalves`, palavras separadas por hífen/espaços, e `Mel - Açúcar`. Retorno limitado à empresa autenticada e pets do tutor indicado.
4. Prévia e contratação real: quatro sextas às 14h30 persistidas na agenda exatamente nas datas verificadas; frequência diária persistindo três ocorrências consecutivas.
5. UI: seleção semanal explícita, troca de dia sem avançar semanas inadvertidamente, alteração de horário exigindo nova prévia, regras mensais e calendário reagindo à alteração da validade.
6. UI personalizada: clicar/remover datas, trocar mês, recalcular quantidade, conferir e confirmar; duas datas e horário 15h20 persistidos no banco.
7. UI com resposta de prévia deliberadamente atrasada: mudar o horário impede o aproveitamento da resposta antiga e não cria contrato sem nova conferência.

Validação: **385 testes aprovados, zero falhas, zero ignorados na execução final**, com concorrência de dois arquivos de teste. Os conjuntos incluem autenticação, multiempresa, clientes/pets, planos, pagamentos, agenda, estoque, granel, importação, financeiro, e-commerce, IA, PDFs e orçamentos.

Na primeira execução com concorrência padrão, um teste já existente de PDF de orçamentos contou quatro requisições em vez de duas. Esse mesmo conjunto passou isolado (10/10), e a regressão geral passou ao limitar a concorrência. Não foi alterado código de orçamentos para fazer a verificação passar. O resultado final e a ocorrência inicial ficam registrados aqui, sem afirmar que o teste original deixou de depender de temporização.

A bancada usa SQLite isolado, HTTP real, JWTs independentes e JSDOM para a UI. As respostas funcionais das APIs vêm dos controllers/services reais; somente o atraso de rede é controlado em um teste específico. Nenhum dado real foi usado.

## Deploy e limites

Copiar frontend/backend respeitando os caminhos e publicar ambos. Não executar migration para esta alteração. Os agendamentos resultantes continuam nas tabelas e vínculos já existentes.

Não houve deploy, acesso ao TiDB de produção ou envio real de mensagens. JSDOM confirma interação/estado, mas não renderização de CSS, dimensões ou uso em dispositivos físicos. A revisão visual após publicar permanece pendente. O patch não migra automaticamente e-commerce ou outros módulos anteriormente pendentes.
