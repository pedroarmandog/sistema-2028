# PetHub — Exclusão de entradas antigas — v32

Pacote cumulativo: inclui v30 (XML/DANFE), v31 (retomada/finalização) e esta correção v32. Base do projeto: commit f4dd78474e7b6d85e609d05b867e342c5de5cb6c do sistema-2028. Não foi aplicado em produção.

## Por que acontecia o HTTP 409

O backend recusava excluir toda movimentação concluída que não tivesse `estoqueProcessado=true`. O marcador foi introduzido no fluxo transacional novo; notas antigas podem ter estoque lançado por outras rotinas, mas continuam com marcador false/nulo. A condição bloqueava inclusive uma entrada antiga sem itens, como a exibida na imagem.

O frontend agravava o problema: removia a nota do cache da lista mesmo quando a API respondia 409. Mostrava apenas “Status 409”, sem a explicação do servidor. No formulário, uma falha na exclusão também não impedia limpar a nota localmente.

## Comportamento corrigido

| Entrada | Exclusão |
|---|---|
| Antiga concluída, sem marcador transacional | Exclui o registro da entrada, mantendo o estoque atual e todos os produtos cadastrados |
| Rastreada, com estoqueProcessado=true | Estorna as quantidades dos produtos da mesma empresa e exclui a entrada, em uma transação |
| Rascunho sem estoque processado | Exclui a entrada sem movimentar estoque |
| Rastreada com saldo insuficiente para estornar | Mantém nota e saldos; informa o motivo da recusa |
| ID de outra empresa ou usuário sem autenticação | Nega a operação; não exclui nem altera dados |

**Nas notas antigas, não existe informação transacional suficiente para determinar com segurança o estorno. Por isso, esta correção permite excluir o registro sem descontar estoque.** Ela não recalcula nem zera saldos antigos. Se você também precisar retirar fisicamente essas mercadorias do estoque, confira o saldo real e registre um ajuste separado. Não é seguro inferir essa baixa somente pelos itens do documento antigo.

A confirmação na lista e no formulário explica essa diferença antes da exclusão. Produtos cadastrados são mantidos. Na lista, só desaparecem registros cuja exclusão foi confirmada pelo servidor. Em lote parcial, os sucessos saem e as falhas continuam visíveis, com o motivo. No formulário, a falha preserva campos, itens e ID em edição.

O fluxo de saídas antigas continua com o bloqueio existente; o pedido e a alteração são para entradas. O caminho financeiro explícito de contas a pagar não foi reimplementado. Não houve migração ou alteração automática em notas, pagamentos, produtos ou estoque existentes.

## SaaS: isolamento por empresa

A nota é buscada por ID **e empresa autenticada** dentro da transação antes de qualquer exclusão. A empresa não é aceita do corpo do cliente. No estorno das entradas rastreadas, cada produto também é buscado na empresa autenticada. Não há busca global por nome, número, fornecedor ou código para adivinhar o produto da nota antiga.

O tratamento é comum a todas as empresas após o deploy, respeitando o filtro de cada sessão. Não há migração ou cópia de dados entre empresas, nem relaxamento de autenticação. O procedimento não adiciona novos acessos públicos a XML/DANFE.

## Aplicação

1. Faça backup do código e banco atuais. Compare o patch se houve alterações posteriores à base indicada.
2. Copie os arquivos do pacote para a raiz do projeto, preservando os demais arquivos. É uma sobreposição cumulativa, não um projeto completo.
3. Instale as dependências pelo procedimento habitual do projeto e faça o deploy/reinicie o backend.
4. **A correção v32 não exige migração.** Se ainda não preparou o armazenamento de XMLs do v30, execute apenas para essa funcionalidade:

```bash
node backend/scripts/preparar-documentos-entrada.js
```

5. Atualize a tela com Ctrl+F5. Os scripts de entrada devem aparecer com `v=20261208-exclusao32`.
6. Marque o checkbox da nota antiga, clique em Excluir, leia o aviso sobre manutenção do estoque e confirme.

Não é necessário reimportar, editar o estoqueProcessado no banco, recriar produtos ou reinstalar o cadastro da empresa. Nenhum registro real do seu banco foi excluído durante esta tarefa. A exclusão de produção ocorrerá somente quando você aplicar o pacote e confirmar a ação na tela.

## Testes

Comando executado:

```bash
node --test tests/entrada-fiscal/*.test.cjs tests/contas-pagar.test.cjs
```

**51 testes passaram, 0 falhas**: os 42 anteriores mais 9 de exclusão. Saída completa em `TESTES-v32.txt`.

Novos cenários:

- Nota antiga sem itens, valor e situação equivalentes ao caso informado: excluída; produtos/saldos/histórico inalterados.
- Nota antiga com itens, inclusive associações para outra empresa: apenas o registro é removido, sem presumir estorno ou tocar produtos.
- Duas empresas: manipular ID alheio resulta em 404; sem autenticação resulta em 401; cada empresa exclui somente a própria entrada.
- Nota rastreada: estoque entra, exclusão estorna corretamente. Saldo insuficiente retorna 409 e preserva nota/estoque.
- Produto de outra empresa em nota rastreada: bloqueado; rascunho exclui sem movimentar estoque.
- Interface: erro do servidor mantém a linha na lista e mostra o motivo real.
- Exclusão em lote parcial: remove apenas sucesso e informa manutenção de estoque legado.
- Formulário: falha preserva campos, itens e ID; sucesso limpa o formulário e avisa que o estoque antigo foi mantido.

As rotas são testadas com requisições HTTP reais contra Express, autenticação e modelos Sequelize em SQLite de teste. A interface usa JSDOM. Os testes de contas a pagar, importação, finalização, XML/DANFE e segurança anteriores também passaram. Sintaxe dos scripts e `git diff --check` passaram.

Não houve teste no banco TiDB da sua empresa nem exclusão da entrada real ID 1. A interface em navegador real precisa ser conferida após o deploy. Os testes comprovam a correção no ambiente de teste, sem alegar operação já realizada em produção.

## Arquivos específicos do v32

- backend/routes/movimentacoesEstoqueRoutes.js — exclusão de registro legado sem estorno presumido; transação/filtros existentes preservados.
- frontend/compras/entrada-mercadoria.js — aviso na confirmação, leitura do erro da API e remoção da lista somente após sucesso.
- frontend/compras/entrada-manual.js — aviso e preservação do formulário quando a exclusão falha.
- frontend/compras/entrada-mercadoria.html e entrada-manual.html — versão de cache dos scripts.
- tests/entrada-fiscal/exclusao-legada.test.cjs e exclusao-interface.test.cjs — novos cenários.
- tests/entrada-fiscal/manual-interface.test.cjs — regressão da exclusão no formulário.

Os demais arquivos são as implementações cumulativas dos v30 e v31. O patch completo contra a base e o manifesto SHA-256 estão incluídos. Relatórios anteriores estão em `referencia/` como histórico; este relatório v32 prevalece sobre descrições anteriores da exclusão e contagens de testes. Nenhum .env, credencial, node_modules ou XML fiscal real foi incluído.
