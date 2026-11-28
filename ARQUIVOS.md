# Arquivos do pacote

48 arquivos novos/alterados: 39 novos e 9 existentes alterados. Além deles, o helper de testes SQLite foi incluído sem alteração.

Mescle as pastas com o projeto existente. Não exclua as pastas do seu projeto.

## Arquivos existentes alterados

- `backend/app.js`
- `backend/middleware/authUser.js`
- `backend/routes/contaReceberRoutes.js`
- `backend/routes/itemRoutes.js`
- `backend/services/pushNotificationService.js`
- `frontend/item/editar-produto.html`
- `frontend/item/editar-produto.js`
- `frontend/item/novo-produto.html`
- `frontend/item/novo-produto.js`

## Arquivos novos

- `backend/ecommerce/contas.js`
- `backend/ecommerce/dominios.js`
- `backend/ecommerce/estoque.js`
- `backend/ecommerce/financeiro.js`
- `backend/ecommerce/http.js`
- `backend/ecommerce/index.js`
- `backend/ecommerce/limites.js`
- `backend/ecommerce/modelos.js`
- `backend/ecommerce/preflight.js`
- `backend/ecommerce/relatorios.js`
- `backend/ecommerce/render.js`
- `backend/ecommerce/servico.js`
- `backend/ecommerce/validacao.js`
- `backend/scripts/criar-demo-ecommerce.js`
- `backend/scripts/preparar-ecommerce.js`
- `frontend/ecommerce/admin.js`
- `frontend/ecommerce/assets/alimentacao.webp`
- `frontend/ecommerce/assets/brinquedos.webp`
- `frontend/ecommerce/assets/conforto.webp`
- `frontend/ecommerce/assets/hero.webp`
- `frontend/ecommerce/assets/higiene.webp`
- `frontend/ecommerce/dist/admin.js`
- `frontend/ecommerce/dist/integracao.js`
- `frontend/ecommerce/dist/loja.css`
- `frontend/ecommerce/dist/loja.js`
- `frontend/ecommerce/dist/painel.css`
- `frontend/ecommerce/dist/painel.js`
- `frontend/ecommerce/dist/ui.js`
- `frontend/ecommerce/integracao.js`
- `frontend/ecommerce/loja.css`
- `frontend/ecommerce/loja.js`
- `frontend/ecommerce/painel.css`
- `frontend/ecommerce/painel.html`
- `frontend/ecommerce/painel.js`
- `frontend/ecommerce/ui.js`
- `tests/ecommerce/core.test.cjs`
- `tests/ecommerce/fixture.cjs`
- `tests/ecommerce/http.test.cjs`
- `tests/ecommerce/ui.test.cjs`

## Apoio de testes, sem alteração

- `tests/helpers/sqlite-caixa.js`

## Preservados e ausentes do ZIP

`package.json`, `package-lock.json`, `.env`, arquivos de credenciais, node_modules, integração de conexão/sessão do WhatsApp e os HTML/CSS originais do Dashboard não foram incluídos para substituição. Ferramentas locais de QA e seus cabeçalhos de autenticação fictícios também não estão no pacote.
