# PetHub — Correção da preparação multiempresa

## Causa confirmada

O log publicado mostra `TypeError M.getTableName is not a function` tanto no diagnóstico quanto na aplicação. O script de migração entregue tinha uma incompatibilidade com as exportações reais do projeto: o índice exporta `DescontoRelacao` como objeto `{ DescontoRelacao, sequelize }`, enquanto o migrador esperava receber o model diretamente. Por isso a execução parava antes de chegar à preparação de `Periodicidade`. Além disso, `CategoriaFinanceira` não é exportado pelo índice central e precisava ser carregado explicitamente.

Os testes anteriores usavam models já normalizados, sem reproduzir esse formato de exportação. A regressão específica foi acrescentada nesta correção.

## Arquivos completos

- Alterado `backend/services/multiempresa/migracao.js`: normaliza models diretos/exportações nomeadas, aceita models registrados na mesma conexão e valida todos os models exigidos antes de iniciar consultas de migração ou DDL. Não altera o objeto de exportação original.
- Alterado `backend/scripts/preparar-seguranca-multiempresa.js`: carrega explicitamente CategoriaFinanceira na mesma conexão.
- Dependência existente incluída, sem alteração: `backend/models/CategoriaFinanceira.js`.
- Testes: `tests/multiempresa/migracao-exportacoes.test.cjs` e dependências de laboratório `fixture.cjs`/`sqlite.cjs`.

O pacote complementa as entregas anteriores. Não substitui o projeto inteiro e não inclui alterações no login, layout, WhatsApp ou dependências npm. Não há migration duplicada: foi corrigida a execução da existente.

## Publicação e conclusão da preparação

1. Faça backup dos arquivos. Extraia o ZIP e mescle `backend` e `tests` nas pastas equivalentes na raiz do projeto, substituindo somente os arquivos presentes.
2. Envie ao GitHub e faça deploy no Render. Não execute novamente o script antigo antes dessa publicação.
3. No Shell do Render, rode primeiro o diagnóstico, sem `--aplicar`:

```bash
node backend/scripts/preparar-seguranca-multiempresa.js
```

4. Confirme que terminou com o relatório JSON (não com exceção). A execução anterior com `--aplicar` pode ter preparado parte das tabelas antes de parar. Não desfaça essas colunas nem atribua proprietários manualmente para contornar a falha.
5. Faça backup do banco e valide em homologação antes da nova aplicação em produção. A migração existente retoma estruturas pendentes; o teste de retomada passou sem duplicar o registro legado.

```bash
node backend/scripts/preparar-seguranca-multiempresa.js --aplicar
```

6. Se houver erro, pare e envie a saída. Se concluir, confira:

```bash
node backend/scripts/diagnosticar-periodicos.js
```

Depois atualize o Dashboard. A conclusão da migração remove a pendência estrutural; o diagnóstico de periódicos usa LIMIT 0 e não verifica todos os dados do card. Cadastros antigos sem empresa proprietária comprovada permanecem isolados. Periodicidades por nome podem precisar de revisão de propriedade para voltar a produzir lembretes no card; não serão distribuídas entre empresas.

A cópia lógica de registros sem proprietário que o próprio migrador realiza não substitui um backup completo do banco. A migração existente também aplica as demais correções de isolamento e bloqueia envios com vínculos inconsistentes; não limita sua atuação ao card de periódicos. O código de conexão WhatsApp e suas filas não foi alterado neste pacote.

## Testes e limitações

335 testes locais passaram; zero falhas, testes ignorados ou cancelados. Os três novos testes cobrem exportação nomeada/ausência no índice, validação antes de alterar schema e retomada de preparação parcial com coluna pendente, registro preservado, proprietário nulo e repetição sem duplicação. O log completo está no ZIP.

A sintaxe dos arquivos alterados passou. O laboratório utiliza HTTP/ORM/JWT e SQLite isolado; não executamos a migração em TiDB/Render nem alteramos dados de produção nesta sessão. A publicação e execução acima continuam necessárias.

## Resultado dos diagnósticos enviados

- Periódicos: preparação multiempresa permanece pendente porque o migrador abortou.
- Contas a pagar: o diagnóstico publicado encontrou todos os campos financeiros exigidos e a consulta compatível passou. A ausência de `estoqueProcessado` não impede o SELECT financeiro corrigido. Isso não comprova a elegibilidade de cada conta individual. A imagem mostra ausência de vencimentos hoje, não mensagem de erro nesse card.
- `/api/ecommerce/acesso` 503: não há corpo da resposta no anexo; permanece pendente distinguir preparação do módulo e configuração. Esta entrega não presume nem corrige sua causa.
