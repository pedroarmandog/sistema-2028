# Rotas do PetHub E-commerce

As permissões são aplicadas no backend. Os caminhos públicos não concedem acesso a dados privados do ERP.

| Método | Caminho | Acesso |
| --- | --- | --- |
| GET | `/api/ecommerce/acesso` | Sessão ERP (consulta do próprio contrato) |
| GET | `/api/ecommerce/gestor/config` | Gestor autenticado + contrato + permissão |
| PUT | `/api/ecommerce/gestor/config` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/publicar` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/recuperar/:id` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/preview` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/relatorios` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/alertas` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/resumo` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/produtos` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/produtos/:id/imagem` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/produtos/:id` | Gestor autenticado + contrato + permissão |
| PUT | `/api/ecommerce/gestor/produtos/:id` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/produtos/lote` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/pedidos` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/pedidos/:id` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/eventos` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/clientes` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/categorias` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/cupons` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/cupons` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/gestor/dominios` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/dominios` | Gestor autenticado + contrato + permissão |
| DELETE | `/api/ecommerce/gestor/dominios/:id` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/dominios/:id/verificar` | Gestor autenticado + contrato + permissão |
| POST | `/api/ecommerce/gestor/midia` | Gestor autenticado + contrato + permissão |
| GET | `/api/ecommerce/admin/indicadores` | Admin autenticado |
| POST | `/api/ecommerce/admin/lojas/:emp/midia` | Admin autenticado |
| GET | `/api/ecommerce/admin/lojas/:emp/dominios` | Admin autenticado |
| POST | `/api/ecommerce/admin/lojas/:emp/dominios` | Admin autenticado |
| GET | `/api/ecommerce/admin/lojas` | Admin autenticado |
| GET | `/api/ecommerce/admin/empresas` | Admin autenticado |
| POST | `/api/ecommerce/admin/painel/:id` | Admin autenticado |
| POST | `/api/ecommerce/admin/lojas/:emp` | Admin autenticado |
| GET | `/api/ecommerce/admin/lojas/:emp/config` | Admin autenticado |
| PUT | `/api/ecommerce/admin/lojas/:emp/config` | Admin autenticado |
| POST | `/api/ecommerce/admin/lojas/:emp/publicar` | Admin autenticado |
| GET | `/api/ecommerce/admin/lojas/:emp/resumo` | Admin autenticado |
| GET | `/api/ecommerce/admin/lojas/:emp/eventos` | Admin autenticado |
| POST | `/api/ecommerce/admin/lojas/:emp/dominios/:id/verificar` | Admin autenticado |
| GET | `/api/loja/:slug/produtos/:id/imagem` | Público da loja; conta/token próprios quando exigidos |
| GET | `/api/loja/:slug/catalogo` | Público da loja; conta/token próprios quando exigidos |
| POST | `/api/loja/:slug/cotacao` | Público da loja; conta/token próprios quando exigidos |
| POST | `/api/loja/:slug/pedidos` | Público da loja; conta/token próprios quando exigidos |
| GET | `/api/loja/:slug/pedidos/:id` | Público da loja; conta/token próprios quando exigidos |
| POST | `/api/loja/:slug/conta/:acao` | Público da loja; conta/token próprios quando exigidos |
| GET | `/api/loja/:slug/conta` | Público da loja; conta/token próprios quando exigidos |
| GET | `/loja/:slug` | Público da loja; conta/token próprios quando exigidos |
| GET | `/loja/:slug/produto/:id` | Público da loja; conta/token próprios quando exigidos |
| GET | `/loja/:slug/sitemap.xml` | Público da loja; conta/token próprios quando exigidos |

`/api/ecommerce/gestor` e `/api/ecommerce/admin` possuem middlewares próprios antes das rotas. As ações de conta são validadas por allowlist. Os POST de checkout exigem revisão da cotação e validação de origem.

O documento de produto é servido por `/loja/:slug/produto/:id`. Cada loja possui `/loja/:slug/sitemap.xml`. O domínio customizado recebe também `/robots.txt` e a prova `/.well-known/pethub-loja`. Imagens e assets usam os caminhos controlados do módulo; o servidor reaproveita os calculadores existentes por aliases somente de leitura.

Consulte o código de `http.js` para o payload exato e `LEIA-PRIMEIRO.md` para configuração.
