# Correção de compatibilidade da listagem de itens

## Evidências e limite da conclusão

O console do usuário mostrou HTTP 500 em `/api/itens`, com e sem parâmetros. O arquivo de logs enviado não continha a requisição nem a exceção correspondente. O teste executado pelo usuário no Render retornou `CONSULTA OK` para `consultarItens(Produto, 'findAll', {limit:0})`. Isso confirma que a leitura básica passa naquele processo, mas não identifica a exceção do handler HTTP em produção.

A revisão do pacote E-commerce v1 mostrou que ele entregava uma nova versão de `itemRoutes.js` que chama funções de `buscaItens` e códigos comerciais, sem incluir os respectivos arquivos auxiliares atualizados. Essa combinação de versões é capaz de gerar erro no handler antes de chegar à consulta básica. A compatibilidade foi reproduzida nos testes com módulo ausente, interface antiga e tabela auxiliar indisponível. Não se afirma que a exceção específica do ambiente publicado foi capturada: não houve acesso a seu stack trace.

## Alterações

- `backend/routes/itemRoutes.js`: usa o helper de ampliação opcional de busca. Mantém a composição do filtro obrigatório da empresa fora da consulta auxiliar.
- `backend/services/buscaItens.js`: evita consultar códigos comerciais quando não há busca; verifica a interface disponível e preserva a pesquisa cadastral se a consulta auxiliar falhar. Falhas da consulta principal continuam sendo erros, não são convertidas em lista vazia. Adiciona ID como critério de desempate na ordenação padrão.
- `frontend/components/pesquisa-normalizada.js` e `backend/services/consultaItensCompativel.js`: arquivos completos de dependência incluídos para manter o pacote coerente; o helper de compatibilidade de imagem continua sem remover filtros da empresa.
- `backend/scripts/diagnosticar-listagem-itens.js`: diagnóstico opcional da rota real, sem retornar linhas e sem alterações no banco.
- Testes e fixtures: acompanham a entrega para reproduzir os cenários de API/compatibilidade.

A rota não faz JOIN de publicação no E-commerce. Produtos do ERP não precisam ser publicados na loja para aparecer. Não foram alteradas regras de publicação, contratos, imagens, preços, estoque ou vínculo de empresa. O pacote utiliza a base Segurança Multiempresa v1 para não reintroduzir suas falhas anteriores.

## Testes executados

**299 testes aprovados; zero falhas.** O log integral está em `TESTES.log`. Foram executadas a suíte específica, a busca/estoque, testes multiempresa, E-commerce, códigos comerciais, granel, login, Taxi Dog, contas a pagar, importação, portal, IA, comprovantes, orçamentos e PDF.

Cenários específicos novos:

1. Lista padrão sem chamada ao módulo opcional de códigos.
2. Busca cadastral preservada com módulo ausente, interface antiga ou consulta auxiliar com erro.
3. Código comercial operacional continua ampliando a busca.
4. HTTP com três usuários/JWTs independentes: somente os próprios itens; anônimo recebe 401.
5. 1.005 produtos com o mesmo nome: todos retornados sem perda/duplicação entre páginas de 1.000.
6. E-commerce instalado e publicado: lista ERP inclui produto publicado, produto não publicado e serviço da própria empresa, sem itens das outras empresas.

Os testes usam modelos/controllers reais com SQLite em memória e adaptadores locais para serviços externos. Não houve consulta a produtos reais em produção, importação, deploy, mudança no TiDB ou envio de mensagens. Compatibilidade de produção precisa ser confirmada após publicar o pacote.

## Reprodução

```bash
node --test tests/itens-listagem-compativel.test.cjs tests/estoque-busca.test.js
```

Use as dependências de desenvolvimento do projeto em ambiente descartável, com Node 24/SQLite integrado. Nenhuma nova dependência de produção foi adicionada. A execução completa é registrada no log entregue.
