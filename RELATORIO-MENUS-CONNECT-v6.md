# Relatório — menus do Connect v6

## Causa

A Central de Integrações não continha o cabeçalho do Dashboard. Usava um carregador de navegação simplificado e a folha do Connect definia regras amplas como `.pc-connect a`, `.pc-connect button` e ocultação de `.sidebar` no mobile. Essas regras alteravam o menu carregado: links e botões recebiam a aparência do conteúdo do Connect.

## Implementação

O bloco de HTML da lateral foi extraído diretamente de `frontend/dashboard.html`, incluindo os itens, IDs, classes e ícones. O cabeçalho foi extraído da mesma página. Não foram redesenhados. As referências relativas foram convertidas para caminhos a partir da raiz; o destaque fixo de Dashboard foi removido da lateral desta página, e o título do cabeçalho passou a Integrações.

As dependências originais de navegação foram referenciadas por caminhos absolutos: dashboard.css, colors.css, Font Awesome, custom-colors.js, dashboard.js, logo-manager.js, api-config.js e novo-atendimento-global.js. Os dois blocos existentes de handlers dos submenus do Dashboard também foram colados. O menu Integrações continua sendo inserido pelo carregador global existente, sem duplicação.

O carregador `sidebar-navigation.js` foi retirado desta página para não sobrescrever o HTML. As regras de componentes do Connect foram restringidas aos descendentes de main/dialog. O recuo próprio de 140px foi retirado: a Central está dentro de `.main-content`, que já aplica o mesmo recuo do Dashboard. Não há redefinição do desenho da lateral ou do cabeçalho.

`dashboard.js` foi preservado com uma condição ao redor de DashboardApp.init e seu intervalo de indicadores. Somente páginas que explicitamente declaram `data-dashboard-widgets="off"` dispensam essas consultas; o Dashboard não possui esse atributo e segue com o comportamento original. O código dos menus, perfil e ajuda continua compartilhado.

## Arquivos

Produção:
- `frontend/integracoes/index.html`
- `frontend/integracoes/estilos.css`
- `frontend/dashboard.js`

Testes:
- `tests/connect/menus.test.cjs` (novo)
- `tests/connect/inicializacao-regressao.test.cjs` (expectativa adaptada para o menu do Dashboard em vez do carregador simplificado)

Não houve alteração em backend, banco de dados, autenticação, permissões ou processamento MCP. Não há preparação de tabela nesta versão.

## Validação

39 testes do Connect aprovados, 0 falhas, pelo comando:

```bash
node --test --test-concurrency=1 tests/connect/*.test.cjs
```

Três testes novos verificam:

1. Comparação estrutural completa dos dois menus com o HTML do Dashboard, desconsiderando comentários/espaços, título, destaque da página e normalizando caminhos. Uma lateral e um cabeçalho, com os arquivos compartilhados presentes.
2. CSS sem as sobrescritas gerais de links/botões e sem ocultação própria da lateral; inicialização dos indicadores protegida pela opção da página.
3. Execução do JavaScript compartilhado em DOM simulado: dropdown Início Rápido, recolhimento da lateral e de main-content, submenu Item → Novo, perfil autenticado e item Integrações único. Nenhuma consulta `/api/dashboard/` é iniciada nesse teste da Central.

A verificação HTTP também confirma os menus no HTML servido e o script compartilhado disponível com MIME JavaScript e caminho absoluto. As regressões anteriores de OAuth, autorização individual, SDK MCP e isolamento de três empresas continuam aprovadas. `node --check frontend/dashboard.js` passou.

## Limites

Os testes de interface usam JSDOM e APIs de teste; não são uma aprovação visual de desktop/mobile. O navegador Chromium local não pôde iniciar por ausência do executável esperado, portanto não foram produzidas capturas renderizadas desta entrega. Não houve navegação na conta real nem deploy no Render. Os ícones mantêm a dependência de CDN já usada pelo próprio Dashboard. A pesquisa de menus e os demais controles conservam o HTML e o comportamento disponíveis no Dashboard, sem acrescentar uma nova implementação.
