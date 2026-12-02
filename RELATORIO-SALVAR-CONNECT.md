# Relatório técnico — salvar configuração MCP por empresa

## Diagnóstico confirmado

O callback anterior enviava PATCH e depois chamava admin(), que substituía toda a lista. Não havia confirmação de sucesso. Em caso de erro, o helper mostrava a mensagem somente no topo da página. Isso explica a ausência de retorno perceptível no card e também descartava alterações não salvas em outros cards.

O anexo de produção não contém resposta HTTP do salvamento, erro SQL ou exceção de autorização. Não se conclui que uma gravação no TiDB tenha falhado. A confirmação do ambiente publicado continua dependendo do deploy e do retorno real da requisição.

## Arquivos

- backend/connect/rotas.js: PATCH existente mantém autenticação, validações e upsert; passa a reler e confirmar a configuração. Retorna o estado persistido no mesmo JSON de sucesso, preservando ok:true para compatibilidade. Divergência gera 409 CONNECT_CONFIG_NOT_CONFIRMED em vez de sucesso não confirmado.
- frontend/integracoes/ui.js: feedback local no card, progresso, proteção de clique duplicado, validação do limite e atualização apenas do card salvo. Preserva rascunhos dos demais cards. Se o backend for anterior e retornar somente ok:true, confirma os valores por leitura antes de mostrar sucesso.
- frontend/integracoes/admin.html, index.html e autorizar.html: somente atualização da versão de ui.js para v=3.
- tests/connect/admin-salvar.test.cjs: cenários de interface com APIs locais, banco em memória e autenticação administrativa real de teste.

Não houve mudança em modelos, tabelas, migrations, limites de negócio, permissões, OAuth, arquivos de WhatsApp/IA, root app.js ou dependências.

## Validação

Comando: node --test --test-concurrency=1 tests/connect/*.test.cjs

Resultado: **28 executados, 28 passaram, 0 falhas**.

Seis novos cenários:

1. Ativação por interface, escopos e limite persistidos, cliente lê módulo ativo, configuração relida pela API e rascunho de outra empresa preservado.
2. Desativação por interface persiste e bloqueia autorização MCP anteriormente emitida.
3. Resposta 403 simulando falha de ambiente aparece no próprio card e não mostra sucesso.
4. Progresso e bloqueio de clique duplicado durante envio; confirmação por leitura compatível com resposta antiga do backend.
5. Limite fora de 1–600 é explicado antes de enviar PATCH.
6. Mudança concorrente divergente, provocada por hook no banco de teste após upsert, não recebe confirmação falsa de sucesso.

O teste de confirmação visual também foi executado contra o ui.js anterior: falhou pela ausência da mensagem no card, reproduzindo a lacuna de feedback. A persistência foi verificada na versão corrigida com requisições HTTP e definições reais de models; a falha de produção no TiDB não foi reproduzida nem presumida.

Os 22 testes anteriores do Connect também passaram, incluindo três empresas, SDK MCP oficial, OAuth, isolamento, revogação, escopos, consultas, bootstrap e apresentação de erro. Banco SQLite em memória, JWTs/contas de teste; sem dados reais de clientes. Testes de interface usam DOM e não são validação em aparelho físico.

node --check de ui.js e rotas.js passou. O estado persistido é relido no backend antes da confirmação; uma corrida entre administradores pode retornar conflito em vez de informar uma configuração já sobrescrita.

## Publicação e limites

Copiar os arquivos completos sobre a versão atual do Connect e publicar. Não rodar migrações para este ajuste. O backend continua exigindo Admin global nas operações administrativas; usuários ERP não recebem permissão de habilitar o adicional. As permissões de consulta continuam independentes do flag comercial da empresa.

O aviso de sucesso refere-se ao salvamento da configuração da empresa, não ao pareamento/conexão externa no ChatGPT/Claude. Cada empresa e usuário ainda precisam das autorizações aplicáveis.

Não foi acessado o Render nem o TiDB real, e não foram alterados dados ou sessões de produção. Se houver erro de autorização, origem ou banco após o deploy, ele deve ser analisado pela mensagem/resposta real agora apresentada junto ao botão. Não foi desativado nenhum mecanismo de segurança para permitir o salvamento.

Rollback: restaurar as cópias anteriores dos arquivos de código; não apagar tabelas ou configurações existentes. O formato novo de resposta é compatível com clientes antigos, e o frontend possui leitura de confirmação para o backend anterior.
