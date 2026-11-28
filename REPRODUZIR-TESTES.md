# Como reproduzir os testes em ambiente descartável

Requer Node 24 (ou Node 22.13+ com `node:sqlite`) e dependências de desenvolvimento da cópia do projeto. Execute em checkout/banco de testes, nunca com workers conectados a contas reais.

O `npm test` original do projeto é um placeholder e não foi modificado. Os comandos usados foram diretos com `node --test`. O laboratório utiliza jsdom 26.1.0, já empregado por testes existentes; se necessário, instale apenas no ambiente descartável com `npm install --no-save --package-lock=false jsdom@26.1.0`. Dependências de produção, incluindo xml2js, devem estar instaladas conforme o package.json original. Não é necessário instalar nada novo no Render por causa deste pacote.

Suíte específica:

```bash
node --test tests/multiempresa/*.test.cjs
```

Regressão executada:

```bash
node --test tests/multiempresa/*.test.cjs tests/ecommerce/*.test.cjs tests/codigos-comerciais.test.cjs tests/granel.test.cjs tests/login-granel-regressao.test.cjs tests/taxidog.test.js tests/contas-pagar.test.cjs tests/importacao-api-produtos.test.cjs tests/importacao-modos.test.cjs tests/listagens-empresas.test.js tests/cliente-portal.test.js tests/cliente-portal-http.test.js tests/pethub-ia-whatsapp.test.cjs tests/pethub-ia.test.cjs tests/pethub-ia-admin-coluna.test.cjs tests/pethub-ia-ui.test.cjs tests/comprovante-venda.test.js tests/orcamentos-estoque.test.js tests/pdf-logo-empresa.test.js
```

A fixture impede conexão a produção: modelos/controllers reais usam SQLite em memória, segredos exclusivos de teste e três empresas fictícias. Cron, transportes WhatsApp/push e armazenamento remoto são substituídos por adaptadores locais que não enviam nada. Há testes HTTP de autorização real de ERP/Admin e testes DOM/VM para a interface e service worker. Outros laboratórios preexistentes têm fixtures próprias.

Warnings observados sem falha: TEXT longo convertido a TEXT pelo SQLite; aviso do router do runtime sobre Promise de outro contexto VM. O banco de produção é MySQL/TiDB, portanto a tradução de códigos de erro do node:sqlite fica exclusivamente em `tests/multiempresa/sqlite.cjs`.
