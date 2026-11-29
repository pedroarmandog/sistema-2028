# Relatório técnico — Planos e Pacotes, visual v2

Data: 29/11/2026.

## Implementação

A reformulação abrange exclusivamente o conteúdo do módulo e os seus componentes de modal. Os elementos do menu lateral e do cabeçalho global permanecem iguais; os arquivos HTML e o carregador de funcionalidades receberam apenas novas versões nas URLs dos assets do módulo.

### Visão geral

Breadcrumb, título, subtítulo, botão de novo plano e filtros compactos. Quatro indicadores principais e seis secundários. Gráfico SVG de contratações por mês, com intervalos de 6/12 meses e personalizado (máximo de 120 meses), tooltip ao passar o mouse ou focar pontos e contagem real por mês. Meses sem registros retornam zero.

O gráfico mede **contratações registradas**, pela data de criação, e não uma reconstrução fictícia do número histórico de planos ativos. Os indicadores existentes mantêm suas regras de cálculo. Comparativos são exibidos somente para vendas e recebimentos quando o mês anterior tem base maior que zero. São meses correntes de Brasília, não meses completos comparáveis por quantidade de dias. Não há comparativo inventado para saldo ativo ou previsão de renovação, pois não há snapshots históricos desses indicadores.

O painel de próximas renovações lista até cinco contratos ativos renováveis em ordem de vencimento, sem restringir artificialmente todos os registros aos próximos sete dias. O indicador financeiro de sete dias permanece separado. Fotos são as já cadastradas; sem foto é usado um ícone de pet.

### Demais abas

- Meus planos: grade responsiva de cards e alternativa em tabela; preços, validade, frequência, serviços, quantidade, economia e edição. Estado vazio com ação de cadastro.
- Contratos: pet/tutor, plano, datas, situação financeira, situação do ciclo e progresso do consumo. A ação Gerenciar mantém as operações de cobrança, renovação, cancelamento e histórico existentes.
- Renovações: resumo de próximos vencimentos, vencidos, ciclos renovados e previsão de sete dias. Lista ciclos renováveis, inclusive os que aguardam pagamento.
- Histórico: identificação de pet, tutor e plano na tabela de consumo; preservados data/hora de Brasília, serviço, quantidade, saldo, profissional, usuário, estorno, paginação, relatórios PDF e ações de WhatsApp.
- Configurações: oito cards separados — gerais, capacidade/duração, automação, relatório, mensagens, renovação, check-in e check-out. Switches e apresentação das variáveis das mensagens.
- Modais: base visual comum com título fixo, centralização explícita, rolagem interna e feedback no próprio dialog. Novo/editar plano possui seções, linhas de serviço, valores individuais/subtotais, remoção discreta, disponibilidade, resumo financeiro atualizado ao digitar e rodapé Cancelar/Salvar. Os demais modais herdam os novos campos, botões, tabelas, switches e cartões sem mudar os fluxos de negócio.

CSS restrito aos seletores do módulo. Breakpoints para notebooks, tablets e celulares; tabelas usam rolagem em seu próprio container. Animações discretas respeitam prefers-reduced-motion. Ícones SVG locais, sem depender de CDN ou instalar bibliotecas.

## Backend e isolamento

Novo GET `/api/planos-pacotes/analise`, somente leitura, sob os mesmos middlewares de autenticação, permissão e liberação do módulo. Empresa obtida exclusivamente por `req.user.empresaId`; parâmetros empresaId/empresa_id não determinam o escopo. Contratos vêm da listagem existente com filtros de cliente, pet, plano, início/fim e situação. O período global continua a se referir ao início do contrato, conforme a regra anterior; o intervalo próprio do gráfico seleciona os meses apresentados.

Pagamentos e fotos são consultados com filtro explícito da empresa e IDs dos registros pertencentes a esse conjunto. Consultas adicionais usam lotes, evitando uma nova consulta por foto ou pagamento. Novos campos no DTO de consumo derivam do snapshot dos contratos da própria empresa. Nenhuma alteração em JWT, permissões, finanças, agenda, saldo, fila de mensagens, conexão WhatsApp ou armazenamento R2.

## Arquivos de aplicação

| Arquivo | Alteração |
| --- | --- |
| frontend/components/planos-pacotes/gestor.js | Reformulação das seis abas, editor de planos, filtros e validação antecipada das seleções de cliente/pet |
| frontend/components/planos-pacotes/ui.js | Ícones, gráfico, indicadores, identidade, feedback dentro de dialog, switches e atualização de campos ao digitar |
| frontend/components/planos-pacotes/estilos.css | Estilos exclusivos do módulo, modais centralizados e regras responsivas |
| backend/planosPacotes/analise.js | Projeção autenticada de série mensal, comparativos, identidades e próximas renovações |
| backend/planosPacotes/rotas.js | Registro da análise e identificação do contrato no retorno dos consumos |
| frontend/atendimento/planos-pacotes.html | URLs dos assets atualizadas |
| frontend/components/planos-pacotes/integracoes.js | Versão dos assets comuns atualizada |
| frontend/components/feature-flags.js | Versão do carregador de Planos e Pacotes atualizada |
| frontend/painel-admin/admin-dashboard.html | Versão dos assets comuns dos modais atualizada |

Novos testes: `tests/planos-pacotes/analise.test.cjs` e `tests/planos-pacotes/redesign-ui.test.cjs`. Nenhuma tabela foi modificada. Não há migration nem novas dependências.

## Evidências de teste

Regressão automatizada: **369 aprovados, zero falhas**. Após o ajuste final para consultas em lote na análise: **34 testes do módulo aprovados, zero falhas**.

Os testes utilizam banco SQLite isolado, HTTP real, JWTs independentes de três empresas de teste e código real de controllers/services. A UI é exercitada em JSDOM com chamadas HTTP ao backend de testes. Não utiliza respostas de API inventadas para fazer o produto aparentar funcionar.

Testes novos verificam:

1. Análise das três empresas retorna somente seu próprio contrato, foto e contagem.
2. Alterar empresaId/empresa_id na query não altera o tenant autenticado.
3. Consultar o pet de outra empresa não retorna contratos/fotos e não acrescenta valores ao gráfico.
4. Requisição sem autenticação retorna 401.
5. Séries de 6/12 meses e personalizadas, meses vazios e rejeição de intervalos inválidos/excessivos.
6. Percentuais reais de vendas/recebimentos e ausência de divisão por zero.
7. Quatro indicadores principais, seis secundários e seis abas com ícones.
8. Criação e edição pela UI, persistência por API, valor 239,90, serviço de R$80 × 4, valor avulso R$320 e economia R$80,10.
9. Alternância cards/tabela, switches e resumo atualizado ao digitar.
10. Tooltip por foco, configuração em oito seções e persistência da capacidade.
11. Prévia sem cliente/pet selecionado mostra orientação dentro do modal.
12. Navegação para contratos, renovações, configurações e histórico preserva seus controles.

Os testes anteriores do módulo continuam cobrindo contratação, recorrência, cobrança única, recebimentos parciais, renovação futura/antecipada, cancelamento, reagendamento, check-in/check-out, baixa idempotente, estorno autorizado, PDF, fotos privadas e fila de lembretes. A regressão mais ampla cobre autenticação, multiempresa, itens, importação, granel, financeiro, ecommerce, app do tutor, IA, comprovantes e orçamentos.

## Limitações e revisão após publicação

- A revisão visual renderizada em navegador não foi concluída: navegador conectado e navegador remoto retornaram conexão recusada ao servidor local isolado. JSDOM não valida dimensões, sobreposições, posicionamento ou renderização de CSS. A responsividade foi implementada, mas a confirmação visual em desktop/tablet/mobile continua pendente.
- Não foi feito deploy nem validação no Render/TiDB de produção. As consultas novas usam os models/atributos existentes e Sequelize, sem SQL específico de SQLite, mas a execução real em TiDB ainda precisa ser confirmada após publicar.
- Não foram enviadas mensagens reais a tutores e nenhum dado de produção foi modificado.
- Alterações não implantam nem substituem a instalação inicial de Planos e Pacotes. O banco deve estar previamente preparado.

Após publicar frontend e backend juntos, confirme visualmente as seis abas, abra um plano e confira a centralização/rolagem no dispositivo utilizado. Esta entrega não declara validação visual ou produção concluída.
