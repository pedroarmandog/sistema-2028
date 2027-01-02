# Navegação compartilhada do ERP PetHub (v72)

A fonte única da estrutura é `sidebar.html`, iniciada a partir do Dashboard e ajustada para caminhos absolutos. Não edite cópias de menus nas páginas.

Após editar a estrutura, execute na raiz do projeto:

```sh
node scripts/gerar-navegacao.cjs
```

O gerador atualiza `menu-config.js`; publique os dois arquivos juntos. `navigation.js` controla cliques, hover, teclado, pesquisa e início rápido, sem carregar os indicadores do Dashboard. `navigation.css` complementa o tema atual sem definir cores de cada empresa.

As páginas do ERP carregam `menu-config.js` e `navigation.js` de forma síncrona no head, usam `<div class="sidebar" data-pethub-sidebar-host></div>` e chamam `window.PetHubNavigation.mount()` imediatamente após o placeholder. Os IDs antigos são preservados para integrações e funcionalidades dos módulos.

`/api/usuarios/me` informa as permissões do próprio usuário autenticado. O componente replica a interpretação legada do middleware (null/array vazio sem restrição configurada; objeto não vazio exige true explícito). Permissões não são inferidas de localStorage. Falha da consulta mantém as opções protegidas ocultas e oferece nova tentativa. APIs continuam responsáveis pela autorização real.

Clínica, planos, IA e e-commerce conservam os serviços existentes. As licenças e configurações de empresa continuam vindo das APIs; recursos desabilitados por feature flags permanecem ocultos, inclusive na busca. O plano exclusivo de e-commerce conserva seu redirecionamento e restringe as opções exibidas ao plano.

Os scripts `inject-sidebar.js`, `sidebar-navigation.js` e os dois `menu.js` antigos são adaptadores de compatibilidade idempotentes. Não carregam `dashboard.js` por caminho relativo nem usam `document.write`.

Não inclua a navegação ERP em login, páginas públicas, app do tutor, app móvel, autorização MCP, painel do proprietário ou visualizador de impressão. Essas interfaces têm contextos próprios.

Validação (Node 24, jsdom 26):

```sh
npm install --prefix tests/navegacao-runtime --ignore-scripts
node scripts/gerar-navegacao.cjs
node scripts/auditar-navegacao.cjs
node tests/navegacao-v72.cjs
node tests/navegacao-integracoes-v72.cjs
node tests/navegacao-infra-v72.cjs
```

Leia o relatório da entrega para escopo, resultados e limitações. Os testes locais usam APIs simuladas e não substituem a conferência visual e autenticada no ambiente publicado.
