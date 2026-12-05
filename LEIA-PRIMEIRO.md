# PetHub — Automações, segmentação e MCP (v10)

Implementação preparada em 05/12/2026. Arquivos completos para a cópia do projeto analisada; não são trechos para colar dentro de funções. Nenhuma alteração foi aplicada ao Render ou ao banco de produção e nenhum disparo real foi feito.

## Pendência anterior à implementação — leia antes de publicar

Nesta cópia falta `backend/services/clienteComunicacao.js`, embora o WhatsApp existente já faça `require('./clienteComunicacao').verificar`. O módulo anterior também referencia `backend/services/marketingScheduler.js`, ausente aqui. Não substituí esses arquivos por permissões fictícias nem alterei a biblioteca do WhatsApp.

Confirme esses arquivos na versão efetivamente publicada e preserve suas versões atuais. **Os novos envios bloqueiam quando não conseguem verificar as preferências de comunicação. Não habilite disparos antes de resolver o diagnóstico.** Os testes usam verificadores e transporte simulados; não comprovam conexão com o WhatsApp nem compatibilidade com diferenças não fornecidas do banco publicado.

Se a versão publicada for mais recente que esta base, compare os arquivos antes de substituir. Não sobrescreva correções posteriores apenas porque os caminhos coincidem.

## Aplicação

1. Faça uma cópia da versão atual do projeto. Copie as pastas `backend/` e `frontend/` deste ZIP para a raiz correspondente, preservando os outros arquivos do sistema. A pasta `tests/` contém testes novos, sem dependências empacotadas.
2. Mantenha o build command e as dependências atuais; esta entrega não troca Baileys, o SDK MCP ou a configuração de sessões.
3. No Shell do Render, na raiz do projeto, execute:

```bash
node backend/scripts/preparar-relacionamento.js
node backend/scripts/diagnosticar-relacionamento.js
```

A preparação cria cinco tabelas adicionais e índices próprios. Não executa alter/force, não apaga dados, não modifica estoque/saldos, não refaz tabelas do ERP e não ativa empresas. Se encontrar estrutura incompatível, interrompe com erro.

4. Após publicar os arquivos e preparar o módulo, abra **Admin → PetHub Connect → Automações, segmentação e permissões de campanhas por empresa**. Endereço: `/integracoes/relacionamento-admin.html`.
5. Escolha a empresa e libere separadamente automações, segmentação, campanhas e ações novas via MCP. Conceda a cada usuário somente as ações necessárias: consultar, segmentar, criar, aprovar, executar e exportar.
6. Abra **Marketing → Segmentação de clientes e automações** (`/integracoes/relacionamento.html`). Na aba Mensagens automáticas, personalize e ative cada evento desejado. Todos os oito eventos novos começam desligados. “Pet pronto para retirada” reutiliza `pet_pronto`, já existente, sem criar outro gatilho.
7. Conexões MCP existentes continuam com seus escopos antigos. Para ações novas, reconecte na plataforma de IA e consinta explicitamente `marketing_segmentar`, `marketing_criar` e/ou `marketing_executar`. A liberação administrativa não acrescenta escrita a tokens antigos.
8. Recarregue o navegador com Ctrl+F5 após a publicação. Teste inicialmente com uma empresa controlada e um tutor autorizado. A entrega não realizou esse teste ao vivo.

## Fluxo de campanha

Segmentar → salvar público → criar rascunho → conferir texto/imagem/público/agendamento → marcar revisão e aprovar → executar.

Criar rascunho não cria mensagens na fila. Alterar texto, nome, imagem, público ou agendamento invalida a aprovação. O backend verifica novamente aprovação, empresa, usuário, assinatura, consentimento, conexão OAuth e conteúdo antes do envio.

Imagens externas podem ser enviadas pela interface de criação; são validadas e persistidas no armazenamento atual. Não há geração paga obrigatória de imagens. A mensagem suporta `{nome_cliente}`, `{nome_tutor}` e `{nome_empresa}`. Outras variáveis de pacote aparecem na configuração de automações.

A execução utiliza `EnvioAgendado`, `Contato`, `Campanha`, `LogEnvio` e a conexão WhatsApp já existente. A fila atual roda a cada cinco minutos; as automações são preparadas a cada minuto. “Enfileirada” não significa “enviada”. Resultado de rede incerto bloqueia reenvio automático e exige revisão.

## Extrato e início de atendimento

No contrato, use “Extrato atualizado, envio e histórico”. A consulta apresenta consumo por serviço, histórico não estornado e agendamentos reais. Sem próximo agendamento, informa “Ainda não agendado”.

Após o check-in, o painel de check-in/check-out oferece “Registrar início do atendimento” a usuários autorizados nas novas automações. Esse registro não muda o enum de status da agenda nem consome saldo. Ative o respectivo modelo em Marketing.

A finalização continua usando a baixa antiga. O processamento lê o evento persistido do checkout; não executa outra baixa. Lembretes legados de saldo/esgotado/renovação têm prioridade para evitar disparos equivalentes novos. A mensagem de extrato é distinta do relatório PDF anterior, que continua disponível.

## Desativar ou reverter

Desative as capacidades da empresa no novo painel. Pendências novas perderão a autorização na checagem final; mensagens antigas mantêm seus fluxos originais. Para reverter código, restaure os arquivos anteriores do seu backup e publique novamente. Não apague tabelas nem históricos para reverter.

Consulte RELATORIO.md para arquitetura, limites e resultados dos testes.
