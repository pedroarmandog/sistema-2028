# PetHub Connect — menus padrão do Dashboard (v6)

## Aplicar

1. Faça uma cópia dos arquivos atuais que serão substituídos.
2. Extraia o ZIP e copie a pasta `frontend` sobre o projeto, mantendo os caminhos:
   - `frontend/integracoes/index.html`
   - `frontend/integracoes/estilos.css`
   - `frontend/dashboard.js`
3. Publique a atualização no Render pelo fluxo normal de commit/push/deploy.
4. Abra a Central de Integrações e atualize com Ctrl+Shift+R se o navegador ainda mostrar a versão anterior.

Não precisa executar migração, mudar variáveis nem alterar o build command. Esta entrega é somente de frontend e pode ser aplicada sobre o Connect v5 já instalado.

A página agora contém os mesmos blocos de HTML da lateral e do cabeçalho do Dashboard. Os caminhos foram ajustados para a raiz do site e o título do cabeçalho é Integrações. São usados o CSS, os ícones, a personalização de cores, o carregador de logo, o JavaScript dos menus e os atalhos já existentes no sistema.

O CSS do Connect foi limitado ao conteúdo e aos diálogos. Ele não troca mais a cor dos links nem o estilo dos botões dos menus. O carregador simplificado da lateral foi removido desta página para não substituir o HTML colado do Dashboard.

A única alteração no JS compartilhado é uma opção para dispensar a inicialização/atualização dos indicadores do Dashboard quando a página tem `data-dashboard-widgets="off"`. Essa opção foi colocada apenas na Central de Integrações. Os menus continuam sendo inicializados pelo mesmo código; no Dashboard os indicadores permanecem habilitados.

O painel administrativo do Connect e a tela pública de consentimento OAuth mantêm seus layouts próprios. Esta alteração corrige a Central de Integrações dentro do ERP.

## Conferir após publicar

- Lateral com os ícones, os submenus e a logo da empresa.
- Cabeçalho com recolhimento do menu, calendário, Início Rápido, campo de pesquisa e usuário.
- Início Rápido e submenus funcionando com os atalhos originais.
- Conteúdo do Connect e botões de conexão preservados.

Testes locais: 39 aprovados, sem falhas. A pasta `tests` contém a regressão da navegação, e `evidencias-testes` contém o log. Não execute testes com dados reais em produção. Não foi feito deploy remoto por esta conversa.
