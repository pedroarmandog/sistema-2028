# Relatório — correção Connect v2

## Falhas confirmadas e limite da investigação

1. A Central v1 referenciava `/frontend/inject-sidebar.js`. Na publicação com frontend servido pela raiz, esse caminho não existe. A resposta 404 é HTML, explicando a recusa de execução por MIME do navegador. Era um erro da referência entregue.
2. A mensagem `PetHub Connect indisponível.` era produzida pelo catch genérico do bootstrap. Ela não identificava qual etapa falhou. O log fornecido posteriormente mostra conexões de banco e mensagens de protocolo WhatsApp, sem exceção `[Connect]`; portanto não confirma a causa exata do 503 publicado.

Instalação do SDK é uma etapa separada de CONNECT_ORIGIN. Ausência de dependências é uma hipótese compatível com o bootstrap e foi reproduzida, mas não está confirmada no Render sem diagnóstico. O banco não deve ser tratado como causa com base somente nos logs de aquisição/liberação.

## Arquivos e mudanças

- `frontend/integracoes/index.html`: referência ao carregador de navegação existente e publicado; versão 2 da URL de ui.js para evitar cache da versão anterior.
- `frontend/integracoes/ui.js`: encerra a indicação de verificação quando a API falha e mantém a mensagem real de erro; não gera dados nem simula conexão.
- `backend/connect/index.js`: valida a origem antes do SDK, carrega efetivamente os exports necessários e distingue origem, SDK, dependências, serviço e rotas. Logs contêm apenas etapa/código, sem valores configurados ou stack.
- `backend/scripts/diagnosticar-connect.js`: novo diagnóstico somente de configuração, carregamento de arquivos e SDK, sem consultas de banco.
- `frontend/sidebar-component/sidebar-navigation.js`: incluído com o conteúdo existente, sem alteração, para garantir disponibilidade do carregador no deploy. Não inicia Dashboard/polling.
- `backend/connect/package.json` e `package-lock.json`: incluídos sem mudança de dependências, para instalação reprodutível do SDK oficial já utilizado pela v1.
- `tests/connect/inicializacao-regressao.test.cjs`: regressões de bootstrap, SDK ausente, origem inválida, MIME e diagnóstico.
- `tests/connect/ui.test.cjs`: apresentação de falha não fica falsamente em verificação.
- `tests/connect/dados.test.cjs`: datas DATEONLY da fixture financeira passam a usar o calendário de Brasília, corrigindo instabilidade do teste após meia-noite UTC. Nenhum cálculo financeiro de execução foi alterado.

Não foram alterados models, estrutura do banco, permissões, consultas operacionais, autenticação ERP/Admin, transporte MCP, fila/serviço de WhatsApp, IA recepcionista ou package.json da raiz. Esta correção não inclui nova migration.

## Testes executados

Comando: `node --test --test-concurrency=1 tests/connect/*.test.cjs`.

Resultado: **22 executados, 22 aprovados, 0 falhas**.

Cenários adicionais ao conjunto anterior:

- SDK propositalmente indisponível: 503 CONNECT_SDK_PENDING com comando de instalação, enquanto endpoint ERP independente permanece 200.
- Origem inválida: código específico sem expor valor ou credenciais fornecidas no teste.
- Bootstrap completo configurado: /api/connect/status retorna 200 com os models e autenticação reais de teste.
- HTTP de arquivos estáticos: antigo endereço 404/text/html; novo endereço 200/JavaScript e sem referência relativa a dashboard.js.
- Diagnóstico: carrega SDK/arquivos sem consultar o banco.
- Interface em 503: erro continua visível e o estado de verificação é encerrado.

Também passaram os cenários existentes do Connect: OAuth/PKCE por HTTP, cliente oficial MCP, três empresas independentes, isolamento/IDOR, expiração, replay, rotação, revogação, escopos, 30 projeções, pagamentos parciais canônicos, paginação e controles administrativos. Banco de testes SQLite em memória; não houve acesso ao TiDB real.

Sintaxe de index.js, ui.js e diagnóstico foi verificada com node --check. A saída da suíte está anexada como evidência.

## Procedimento de publicação e limitações

Aplicar sobre v1, preservar o build atual e acrescentar instalação do prefixo backend/connect, publicar com build e atualizar a Central. O script de diagnóstico permite distinguir o que continua faltando. A preparação das tabelas continua sendo a da v1, somente se ainda estiver pendente.

Não foi instalado SDK no Render por esta execução, não foi alterado o banco real e não foi validada uma conta externa de ChatGPT/Claude. O 404 está corrigido na cópia entregue; a disponibilidade do módulo em produção depende de publicar, instalar e verificar o ambiente. O trecho de log recebido não sustenta afirmar uma causa externa exata para o 503.

Para rollback de código, restaure as cópias anteriores dos arquivos substituídos. Não apague tabelas ou credenciais de integração. O diagnóstico não altera registros.
