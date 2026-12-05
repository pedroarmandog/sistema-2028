# Relatório técnico — PetHub v10

## Resultado e validação

Implementado um módulo adicional `backend/relacionamento`, com telas em `frontend/integracoes/relacionamento*`, aproveitando os cadastros, contratos, consumo, mensagens automáticas, campanhas, contatos, mídia, envios e logs existentes.

A execução integral de regressão passou: **140 testes, 140 aprovados, zero falhas**, incluindo os 48 testes iniciais. São 14 testes novos e 126 testes já existentes. Depois dos ajustes finais de validação/seleção do público, os testes afetados também foram repetidos; os logs acompanham a entrega.

Os testes usam SQLite isolado, HTTP real local e OAuth/PKCE, com transporte de mensagens e dependências externas simuladas. Não testei WhatsApp, R2, TiDB ou Render em produção. Não houve publicação, acesso a credenciais ou disparo real.

## Arquitetura e preservação

- `Campanha`, `Contato`, `EnvioAgendado`, `LogEnvio` e `MensagemAutomatica` continuam sendo os registros operacionais de Marketing.
- O novo registro de campanha guarda versão, público aprovado, aprovador, hash da imagem/configuração/conteúdo e chave idempotente. O rascunho não cria mensagens pendentes.
- O registro de evento é um livro de idempotência e auditoria; não é uma segunda conexão ou um disparador WhatsApp. Entrega é feita somente pela fila existente.
- A fila recebe uma ramificação exclusiva dos contextos `relacionamentoCampanha` e `relacionamentoEvento`. Os contextos antigos seguem a implementação anterior. A ramificação usa claim condicional, ID estável, revalidação final e bloqueio conservador de resultado incerto. Interrupções não são tratadas como sucesso ou repetidas cegamente.
- A criação de mensagens e a execução são serializadas pela trava de empresa já usada pela agenda, com transação SQL e restrições únicas.
- Os endpoints antigos de iniciar/continuar campanha não iniciam o worker antigo para campanhas novas que exigem aprovação. A pausa de uma campanha existente no disparador impede novos envios dessa campanha na checagem final.
- Não foram modificados `whatsappService.js`, QR, SSE, reconexão, autenticação de sessões ou biblioteca de WhatsApp. Não foram alterados preços comerciais.
- A inicialização das capacidades adicionais é independente; ausência de migração retorna erro próprio e não deve impedir os módulos anteriores.

## Pacotes

O extrato consulta contrato, pet e tutor da própria empresa; compara o saldo do snapshot com os consumos válidos e bloqueia notificação em caso de divergência. Exibe serviços separadamente, datas de atendimentos e próximos agendamentos vinculados. Cancelamentos, renovações e estornos invalidam mensagens obsoletas antes do envio. Não cria datas futuras.

A baixa permanece integralmente no serviço antigo de Planos e Pacotes. Eventos persistidos de checkout/check-in/renovação são consumidos por cursor, com chave única, após ativação. Transições da agenda geram os eventos adicionais. O início explícito registra evento separado, preservando os status atuais da agenda.

Novos modelos: pet chegou, atendimento iniciado, atendimento finalizado, extrato atualizado, pacote próximo de acabar, pacote finalizado, renovação próxima, pacote renovado. O nono evento solicitado (pronto para retirada) reutiliza o existente `pet_pronto`.

Modelos são acrescentados sem sobrescrever mensagens personalizadas ou ativação antiga. Permitem ativação, edição, exemplo de prévia, restauração do padrão, atraso, dias antes, horário e limiar de saldo. Histórico mostra o estado real de `EnvioAgendado`.

A previsão de renovação apresentada deriva do vencimento de contrato renovável; não significa que uma cobrança ou novo contrato já foi confirmado. A renovação efetiva é apresentada separadamente pelo contrato sucessor.

## Segmentação

Serviço único compartilhado entre interface de Marketing e MCP. Consulta os itens JSON das vendas e resolve produtos e clientes dentro da empresa. Considera vendas pagas/parciais; exclui canceladas e itens estornados/devolvidos e desconta quantidades devolvidas. Registros ambíguos são excluídos ou provocam revisão, com avisos, em vez de inventar valores.

Filtros E/OU por produto, marca, categoria, período, contagem, quantidade, intervalo médio, gasto, ticket, ausência/interrupção de compra, serviço, frequência, banho avulso, último atendimento, pacotes, grupo, espécie/raça/porte, aniversários e situação ativa. Produto/marca/categoria com E precisam corresponder ao mesmo item.

Resultados contêm IDs, nome, critério, última compra, produtos/marcas, quantidade, gasto e elegibilidade. Sem números de telefone no MCP. Há segmentações salvas, atualização, paginação no MCP e na tabela de resultados, remoção de destinatários, campanha e exportação protegida por permissão.

Espécie usa atributo do pet quando disponível ou `Raca.tipo` da própria empresa. A fonte analisada não tem coluna de espécie no Pet; casos ausentes/ambíguos não são inferidos. Não adicionei coluna nem reclassifiquei pets.

## MCP e recepcionista

Ferramentas adicionadas: `consultar_itens_vendas`, `segmentar_clientes`, `consultar_extrato_pacote`, `criar_campanha`, `visualizar_campanha`, `executar_campanha`.

As ferramentas antigas mantêm nomes, entrada e resposta. O catálogo ganha uma propriedade adicional que documenta a expansão. Novas entradas usam whitelist e validação de schema; não aceitam SQL nem empresa fornecida pelo modelo.

A consulta de itens exige clientes/vendas/estoque; a segmentação exige os módulos que abastecem suas métricas. Concessões adicionais dependem da liberação da empresa e da permissão individual. A aprovação ocorre somente na interface do PetHub. Tokens de leitura existentes não recebem os três escopos novos automaticamente. Revogação, assinatura e permissões atuais são conferidas novamente, inclusive no envio de campanhas originadas pelo MCP.

A recepcionista recebe `consultarPacotes`, sob a funcionalidade já autorizada de agendamentos. Resolve o tutor pelo telefone autenticado e exige que o pet seja dele. Não altera consumo ou agenda. O reagendamento continua nas propostas/confirmacões anteriores. Corrigida a seleção opcional de atributo `especie` no helper de pet para não consultar coluna inexistente na base fornecida.

## Limites e considerações

- Consulta de vendas: período comum de até 732 dias, até 20 mil vendas/100 mil itens por consulta, páginas de até 200 itens. Bases maiores exigem refinar a consulta; não há truncamento silencioso.
- Nunca comprou, interrompeu e dias sem compra consultam histórico disponível até a data final, também com limite de 20 mil vendas. Interrupção tem prazo configurável, padrão 60 dias.
- Segmentação: até 10 mil clientes, 30 mil pets e atendimentos, 20 mil contratos, 30 mil vínculos e 20 filtros por consulta. Os atendimentos anteriores ao período são usados para identificar a última visita. Frequência de atendimento representa a quantidade no histórico consultado, não uma previsão.
- Campanha: até dois mil clientes; telefones repetidos são deduplicados. Não presume consentimento: consulta o verificador anterior e bloqueia na ausência/erro. Revalida telefones aprovados para impedir envio a um número alterado posteriormente.
- Imagem: PNG/JPEG/WebP até 8 MB, armazenamento e validação atuais, propriedade da empresa, hash conferido na aprovação e no envio. Não há download arbitrário de URL fornecida pela IA.
- Marca/categoria antigas sem snapshot usam cadastro atual do produto, explicitamente sinalizado. Preço unitário ausente retorna nulo; não é inventado como zero. Valores dos itens não equivalem ao caixa/recebimentos nem incluem necessariamente rateio de desconto geral, frete e outros ajustes da venda.
- Sem garantia de entrega exatamente uma vez na rede. Há idempotência de eventos/enfileiramento/claim e bloqueio de tentativas incertas, com revisão necessária. Não são inventados indicadores de entrega/leitura.
- O diagnóstico anterior detecta uma dependência ausente nesta cópia: `clienteComunicacao.js`. Também há referência anterior a `marketingScheduler.js` ausente. Recuperar da versão publicada é pré-requisito operacional; não foi alterada a política antiga de comunicação.

## Testes de regressão reproduzíveis

Execute na raiz com as dependências de teste do projeto instaladas:

```bash
node --test --test-concurrency=1 tests/planos-pacotes/invariantes.test.cjs tests/planos-pacotes/fila.test.cjs tests/planos-pacotes/http.test.cjs tests/connect/core.test.cjs tests/instancias-disparador.test.js tests/whatsapp-protocolo.test.cjs tests/relacionamento/*.test.cjs tests/pethub-ia.test.cjs tests/connect/admin.test.cjs tests/connect/dados.test.cjs tests/connect/usuarios.test.cjs tests/connect/ui.test.cjs tests/connect/admin-salvar.test.cjs tests/connect/inicializacao-regressao.test.cjs tests/connect/bootstrap.test.cjs
```

Casos novos cobrem: três empresas, IDs cruzados, canceladas/devoluções, AND/OU, histórico anterior ao período, rascunho sem envios, aprovação e edição, execução concorrente, mudança de telefone, opt-out, desativação, idempotência, saldo multi-serviço, ausencia de datas futuras, mensagens padrão desligadas, falha de comunicação, claim, resultado incerto, autenticação/origem/rotas, migração repetida, isolamento da recepcionista e OAuth real com tokens antigos/novos/revogação.
