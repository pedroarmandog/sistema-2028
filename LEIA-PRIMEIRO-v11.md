# PetHub — Correções de mensagens e push v11

## Aplicação

Copie as pastas backend/ e frontend/ deste ZIP para os caminhos correspondentes na raiz do projeto e publique novamente no Render. Os arquivos são completos. Preserve os demais arquivos e as variáveis de ambiente. Faça um backup da versão publicada antes de substituir arquivos.

**Não há migração de banco nesta correção.** Não rode sync/alter/force nem apague tabelas. Não troque as chaves VAPID como tentativa inicial, não apague sessões do WhatsApp e não limpe inscrições dos outros dispositivos.

Depois de publicar, atualize o navegador com Ctrl+F5. No app instalado do gestor, feche e reabra para receber o service worker v16. O app tem versionamento novo dos scripts de push. Se houver uma versão aguardando atualização, use a atualização normal do app.

A correção usa a conexão existente do WhatsApp, sem alterações em whatsappService.js, QR Code, biblioteca ou política de reconexão. Nenhuma mensagem foi enviada e nenhum dispositivo real foi inscrito durante os testes. Publicação e validação no seu dispositivo ainda precisam ser feitas.

## 1. Produto recorrente

O app informava que as recorrências eram processadas pelo ciclo da fila, mas não havia chamada ao processador. Reintegrei o processamento ao cron existente de cinco minutos. O arquivo marketingScheduler.js estava ausente nesta cópia, apesar de referenciado em outras partes da agenda; ele foi restaurado com o planejamento compartilhado de agenda e recorrência.

A recorrência considera a data devida e a hora configurada em Brasília. Atrasados são recuperados, com uma mensagem por ciclo; a próxima data só é gravada após a mensagem ser persistida na fila, na mesma transação. Falha ao enfileirar não consome o ciclo. A identidade usa o vencimento do ciclo, sem mudar a cada tentativa ou reinício.

Templates desativados continuam desativados. Clientes inativos, sem telefone válido ou de outra empresa não geram o envio. Pausar/cancelar o lembrete impede o disparo pendente na checagem final. É preciso haver um lembrete ativo e a mensagem de Produto Recorrente estar ativada no Marketing.

O cron depende do processo da API estar em execução. Não foi contratado nem criado um serviço externo para manter Render adormecido ativo. Com a API ativa, a geração/envio é considerada no próximo ciclo, aproximadamente a cada cinco minutos; não é uma promessa de segundo exato.

## 2. Lembrete de agendamento duplicado

Os dias anteriores vencidos eram convertidos todos para o momento atual. Exemplo: marcar hoje com lembretes 3, 2, 1 e 0 dias criava vários avisos para agora. A nova regra descarta dias já passados e mantém só os dias configurados que ainda se aplicam. Valores de dias repetidos são únicos.

Há deduplicação transacional por empresa, agendamento, tipo de mensagem e dia do disparo. Continua sendo possível avisar em dias diferentes, conforme a configuração. A reserva do envio impede que cron/cliques simultâneos enviem a mesma linha duas vezes. Pendências legadas equivalentes são canceladas no momento de processar, preservando o histórico e o primeiro envio.

Reagendamento invalida pendências antigas e a versão do horário é conferida antes do envio. Cancelamentos e automações desativadas também são respeitados. O processo de mensagens automáticas usa IDs estáveis; resultado incerto de rede não é repetido automaticamente, exigindo revisão para evitar duplicação.

Corrigi também os caminhos dos botões “Enviar 1”/“Enviar Todos”: processarEnvio é exportado com resultado real e processarFila respeita a empresa autenticada. Não se informa sucesso só porque a função foi chamada.

## 3. App do gestor — Push

O fluxo anterior chamava subscribe sempre, exigia controller da página em vez de verificar o worker da inscrição, não reutilizava inscrições válidas e só verificava a inscrição local. Ele também podia aguardar indefinidamente o worker e exibir alerta técnico bruto.

Agora há: ativação única para cliques simultâneos; prazo de ativação do worker; verificação da chave pública; reutilização de inscrição válida; renovação só da inscrição deste dispositivo quando a chave é diferente; uma única nova tentativa para AbortError; confirmação do cadastro no backend. A interface não informa “ativado” quando salvar no servidor falha. O endpoint de estado é isolado por usuário e empresa e não devolve chaves.

Não foi alterado o par VAPID nem foram apagadas inscrições de outros dispositivos. A API de inscrição depende do serviço push do navegador e não pode ser validada apenas com testes locais. Se persistir “Push service error” com o app atualizado, o retorno identifica PUSH_SERVICE_UNAVAILABLE na etapa inscricao. Verifique permissão do site, rede/VPN/bloqueadores e suporte do navegador. No iPhone, abra o app pela Tela de Início. Se houver 503 em /api/push/vapid-public-key, confira no Render o par VAPID já usado; não envie a chave privada.

Referência técnica: https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe e https://developer.mozilla.org/en-US/docs/Web/API/PushManager/getSubscription.

## Validação

A suíte de regressão passou com **122 testes aprovados e zero falhas**, incluindo os 48 testes iniciais, pacotes, fila, protocolos de WhatsApp, MCP, recepcionista e os novos casos. Depois do ajuste final, foram repetidos os testes afetados; o conjunto específico terminou com **11 testes aprovados**, incluindo execução do controller real com banco local.

Os testes cobrem fuso de Brasília, dias passados/repetidos, concorrência, empresas distintas, duplicatas legadas, ciclos de produto, falha de enfileiramento, template desligado, reagendamento/cancelamento, reutilização/renovação de push, cliques simultâneos, falha externa, erro ao salvar e isolamento da consulta da inscrição.

Banco SQLite isolado e transporte externo simulado; não há teste de entrega real de WhatsApp, de FCM/APNs ou do banco TiDB publicado. Os logs acompanham em validacao/. Arquivos em tests/ são testes novos e usam as dependências/fixtures de teste existentes no projeto.

Para conferir especificamente a correção, na raiz com as dependências de teste:

```bash
node --test --test-concurrency=1 tests/correcoes-v11/*.test.cjs
```

## Compatibilidade e reversão

Use sobre a versão atual do projeto analisado. Se houver alterações posteriores nesses mesmos arquivos publicados, compare antes de substituir. Não é necessário habilitar o módulo de automações/MCP v10 para os lembretes convencionais: a integração adicional permanece opcional.

A versão publicada já deve conter os arquivos de integração existentes, incluindo clienteComunicacao.js usado pelo serviço WhatsApp anterior. Esta entrega não substitui o verificador de preferências por uma função permissiva.

Para reverter, restaure os arquivos do backup e publique. Não apague as mensagens/históricos nem desative outras empresas. Como houve alteração de cache do app, use atualização normal do service worker ao reverter também.
