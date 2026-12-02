# Relatório técnico — PetHub Connect OAuth v5

Data: 2 de dezembro de 2026.

## Evidência / causa

A URL e a imagem fornecidas exibem o parâmetro `ui_locales=pt-PT` e o erro “Parâmetros não permitidos”, código `INVALID_REQUEST`. No método `pedido` de `backend/connect/servico.js`, `V.chaves` recusava esse parâmetro antes de consultar o cliente OAuth ou abrir o consentimento. Dois testes de regressão novos falharam antes da correção, reproduzindo HTTP 400 em vez do redirecionamento HTTP 303 esperado.

## Alteração

Único arquivo de produção alterado: `backend/connect/servico.js`.

A preferência opcional `ui_locales` passa a ser aceita como texto limitado a 256 caracteres, com códigos de idioma separados por espaço. Arrays/valores duplicados, caracteres de controle e texto fora do formato permitido são rejeitados. O campo não é persistido nem usado para selecionar usuário, empresa, módulos, audiência ou callback. A página continua em português; esta entrega não acrescenta tradução da interface.

A lista restrita dos demais parâmetros continua ativa. Não houve liberação genérica de query strings. PKCE S256, validação de cliente e callback cadastrado, resource, state, consentimento individual e permissões da v4 permanecem no fluxo.

Não há migração, dependência nova, alteração de esquema, variável de ambiente, configuração do Render, integração WhatsApp ou arquivo de autenticação de login modificado.

## Validação

Suíte completa do Connect: **36 testes aprovados, 0 falhas**. Ambiente local com três empresas fictícias, JWTs independentes, banco SQLite em memória e APIs HTTP; suíte preexistente inclui o cliente oficial MCP.

Novos testes:

1. Solicitação OAuth com a mesma estrutura da URL reportada e `ui_locales=pt-PT`: HTTP 303 para consentimento; leitura de módulos autorizados; consentimento por usuário autenticado; callback cadastrado e state preservados; troca de código com PKCE; access token válido e limitado aos módulos consentidos.
2. Solicitação sem idioma, com `pt-BR` e com `pt-PT en-US`: aceita. Idioma acima do limite, caractere de controle, parâmetro de empresa indevido, parâmetro duplicado, PKCE plain, callback adulterado e resource adulterado: HTTP 400.

Os demais 34 testes de autorização, isolamento, SDK, consultas, interfaces e preparação também passaram. Os logs completos, inclusive a reprodução anterior à correção, estão em `evidencias-testes`.

## Publicação e limites

Aplicar o arquivo completo sobre a v4 e publicar o backend. Iniciar uma nova tentativa pelo ChatGPT após o deploy. Nenhum dado ou autorização real foi alterado durante o trabalho. O teste HTTP reproduz o formato da solicitação, mas utiliza client_id, state e PKCE fictícios gerados no próprio ambiente de teste; a URL real do usuário não foi acionada. O consentimento e o retorno na conta real do ChatGPT ainda dependem da validação após a publicação.
