# PetHub — Centro de Resultado com o dropdown da Categoria (v9)

Esta versão substitui o modal centralizado da v8 pelo dropdown solicitado na imagem.

## Aplicar

1. Faça uma cópia dos arquivos atuais.
2. Extraia o ZIP e copie a pasta `frontend` sobre o projeto, mantendo os caminhos.
3. Publique no Render e atualize Novo Produto/Editar Produto com Ctrl+Shift+R.

Não precisa de migração, comando no Shell, mudança de dependências, variáveis ou build command. Os arquivos são completos e incluem as duas telas, para aplicação sobre a versão anterior. As correções de fotos do backend são preservadas.

## Resultado

O Centro de Resultado utiliza os mesmos elementos e estilos da Categoria:

- Wrapper `.select-wrapper`.
- Lista `.select-dropdown`.
- Opções `.select-item`.
- Mesma regra de posição abaixo do campo, largura mínima igual à do campo, fundo, borda, sombra, hover, espaçamento e rolagem definidos pelo CSS já existente em cada página.

Não há dialog, janela centralizada, fundo escurecido ou campo separado de pesquisa. A folha adicional do seletor foi esvaziada de regras visuais: o estilo vem integralmente do CSS da Categoria.

Clicar ou focar o campo abre a lista imediatamente. Todas as opções são exibidas ao abrir, mesmo se já houver valor preenchido. Digitar no próprio campo filtra a lista; clicar novamente volta a mostrar todas. Selecionar grava somente a descrição do centro. Clicar fora ou pressionar Escape fecha sem trocar o vínculo atual.

Os centros são carregados pela API autenticada `/api/centros` a cada abertura. Nenhuma lista fixa ou cache local de outra empresa foi introduzido. Falhas de API são informadas dentro da própria lista, com tentativa novamente.

## Arquivos de produção

- frontend/components/centro-resultado-seletor.js
- frontend/components/centro-resultado-seletor.css
- frontend/item/novo-produto.html
- frontend/item/editar-produto.html
- frontend/item/novo-produto.js
- frontend/item/editar-produto.js

## Validação

16 testes locais aprovados, 0 falhas. Incluem comparação das classes e do posicionamento com o dropdown de Categoria das próprias páginas, clique inicial, foco+clique sem requisições duplicadas, filtragem, descrição correta, atualização da lista, erro/repetição, resposta atrasada, teclado, required e isolamento da API com três empresas.

```bash
node --test --test-concurrency=1 tests/centro-resultado-modal.test.cjs tests/multiempresa/interface.test.cjs tests/multiempresa/isolamento.test.cjs
```

O primeiro arquivo conserva o nome da regressão da v8, mas agora testa o dropdown e a ausência de dialog. Os testes de interface usam JSDOM; não houve inspeção visual renderizada ou deploy remoto nesta entrega. A versão de cache publicada é `20261203-centros9`.
