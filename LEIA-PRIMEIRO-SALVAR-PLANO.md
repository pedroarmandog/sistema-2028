# PetHub — Correção de salvamento de planos

## Aplicação

Copie e mescle as pastas `backend` e `tests` do ZIP nas equivalentes da raiz do projeto, substituindo o arquivo existente. Faça o deploy no Render e tente salvar o plano novamente.

Não há nova migration ou dependência de produção. Esta entrega complementa Planos e Pacotes v1. O frontend e os arquivos de centralização do modal não são substituídos.

## Problema identificado e reproduzido

A busca de serviços usava projeção restrita de campos, enquanto a validação no salvamento fazia `Produto.findOne` sem definir atributos. Isso gerava SELECT de todas as colunas do model, inclusive `imagemVersoes` e outros metadados opcionais. Em banco legado sem essas colunas, a busca podia mostrar o serviço corretamente, mas salvar/editar o plano falhava com 500.

Foi reproduzido no laboratório: remover somente `imagemVersoes` e `duracaoHoras` da tabela do ambiente isolado fazia o POST retornar 500 antes da correção. Depois dela, o POST passou a retornar 201, a edição 200 e a referência ao serviço de outra empresa continuou bloqueada com 404.

A consulta de Produto na validação do módulo agora seleciona apenas `id`, `nome`, `tipo` e `preco`, preservando o filtro obrigatório por `empresa_id` e a transação existente. Nenhum dado do banco de produção foi removido. Campos obrigatórios ausentes continuam sendo um erro real; não há fallback que invente serviços ou preços.

O valor `239,90`, quantidade 1, duração 60 minutos e preço cadastrado do serviço de R$ 75,00 foram contemplados no teste de regressão, com dados fictícios.

## Validação

35 testes passaram: os testes do módulo Planos e Pacotes, o novo cenário de banco legado e a regressão de listagem de itens. A sintaxe dos arquivos de backend foi conferida. Testes usam APIs reais do projeto e SQLite isolado, não seu TiDB ou empresa real.

O HTTP 500 enviado não contém a exceção do Render. Portanto a incompatibilidade está comprovada no código/laboratório, mas a causa exata da falha publicada ainda precisa ser confirmada pelo log ou diagnóstico caso persista após publicar.

## Se continuar falhando

Execute no Shell do Render, após publicar os arquivos:

```bash
node backend/scripts/diagnosticar-planos-pacotes.js
```

Envie a saída completa. O comando é somente leitura: SELECTs LIMIT 0, sem retorno de cadastros e sem migration. Confere a consulta de Empresa usada como trava, os quatro campos de Produto necessários e as oito tabelas do módulo. Também testa o SELECT completo legado para distinguir a ausência de campos opcionais. Um erro somente em `Produto (cadastro completo legado)` não impede a consulta restrita corrigida.

Se todas as consultas passarem e o POST ainda falhar, envie também a linha `[Planos e Pacotes]` no log do Render no momento do salvamento. O diagnóstico limitado não testa inserts, conteúdo individual dos registros ou permissões de escrita; não deve ser interpretado como confirmação completa do funcionamento em produção.
