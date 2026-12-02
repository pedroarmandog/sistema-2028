# Correção — Salvar empresa no Admin MCP

## Aplicar

1. Guarde uma cópia dos arquivos correspondentes antes de substituir.
2. Extraia o ZIP na pasta principal do projeto, preservando as pastas backend, frontend e tests.
3. Publique os arquivos normalmente no GitHub/Render e atualize a página do Admin Connect.

Este pacote complementa o Connect já instalado e as correções anteriores. Não precisa executar preparar-connect.js novamente. Não há nova dependência, variável ou migration. Não substitui o package.json da raiz, app.js, WhatsApp ou autenticação.

## Resultado esperado

Ao clicar em **Salvar empresa**:

- O botão mostra **Salvando…** e impede clique duplicado enquanto aguarda a resposta.
- Campos desse card ficam temporariamente bloqueados para não misturar alterações com a requisição em andamento.
- A API grava e relê a configuração para confirmar empresa, habilitação, módulos e limite.
- O próprio card mostra **Configuração salva e confirmada. MCP ativado/desativado para esta empresa.** e o estado gravado.
- Erros aparecem junto ao botão, sem depender de uma mensagem fora da área visível no topo da página.
- Salvar um card não recarrega os demais nem descarta alterações ainda não salvas de outra empresa.

Se ativar sem selecionar módulos, o resultado explica que ainda falta autorizar módulos. Usuários da empresa também continuam sujeitos às suas próprias permissões.

Os HTMLs usam a versão 3 do endereço de ui.js para carregar a atualização sem reutilizar a URL anterior em cache.

## Se aparecer erro

Copie a mensagem exibida abaixo do botão. Se a resposta não chegar, consulte F12 → Rede → PATCH /api/admin/connect/empresas/ID e envie apenas status e Resposta, sem token/cabeçalhos.

O log anexado antes da correção continha somente atividade do banco e não confirmava o retorno do PATCH. Não foi possível afirmar uma falha de gravação no ambiente real. A falha reproduzida foi a ausência de confirmação visível e o recarregamento global dos cards.

## Validação

28 testes locais do Connect aprovados, incluindo salvamento por interface contra HTTP e banco reais de teste, ativação, desativação, leitura posterior, erro 403, clique duplicado, preservação de rascunhos, limite inválido e conflito de gravação. Não houve alteração em produção.
