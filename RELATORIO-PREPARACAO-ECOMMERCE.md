# Relatório técnico — preparação do E-commerce

Data: 29/11/2026.

## Causa confirmada e investigação

O comando em produção parou no preflight de `itens.estoqueAtual`, antes de criar as tabelas do e-commerce. O HTTP 503 visto no Admin decorre da preparação desse módulo ainda pendente.

O log informa a incompatibilidade com a exigência antiga, mas não revela o tipo físico atual da coluna. Portanto, não foi presumido que a base é INTEGER, DOUBLE ou DECIMAL(10,2). O novo processo consulta os metadados reais e decide se precisa fazer alguma conversão.

Foram encontrados dois problemas no código anterior:

1. O preflight aceitava somente DECIMAL(15,3), rejeitando formatos com mais capacidade já adequados.
2. A migração de granel transformava todo formato diferente em DECIMAL(15,3), podendo reduzir a escala/faixa de um DECIMAL mais amplo. A auditoria anterior verificava apenas faixa, não perda de casas decimais.

## Correção

- Novo helper de precisão compartilhado: aceita DECIMAL/NUMERIC com pelo menos 12 dígitos inteiros e 3 casas decimais.
- Mantém formatos já compatíveis. Para formatos insuficientes, preserva a maior escala e capacidade inteira existentes. BIGINT recebe destino capaz de preservar sua faixa. Tipos não numéricos ou precisões fora dos limites suportados são recusados para revisão, sem tentar converter texto ou reduzir valores.
- A auditoria testa tanto faixa quanto diferença que seria causada por ROUND na escala de destino. O planejamento inteiro acontece antes de qualquer DDL. A comparação de faixa não usa ABS sobre BIGINT mínimo para evitar overflow desse operador.
- A migração de granel existente foi reaproveitada. Sua função continua exportada; agora planeja antes de aplicar e reconhece colunas sem depender da caixa do nome.
- O novo modo `preparar-ecommerce.js --preparar-base` gera backup conferido, repete a auditoria, prepara os pré-requisitos e só depois valida/cria as tabelas próprias do módulo.
- A execução direta de preparar-granel.js também faz backup antes de aplicar. A função interna de migração permanece utilizável por código/testes existentes.
- O comando sem a flag nova mantém a validação anterior à preparação do canal: não passa a modificar automaticamente a base ERP de maneira implícita.
- Marcadores estoqueProcessado ausentes são adicionados em vendas, entradas e saídas com default false, preservando a regra existente de não assumir processamento dos documentos históricos.
- São acrescentados, somente se ausentes, os três campos já exigidos pelo checkout: status_fiscal, modo_emissao e indicador_presenca em vendas. O histórico recebe NULL, sem mudar o campo status financeiro ou declarar notas pendentes/emitidas. Campos que já existem não são redefinidos.
- Campos essenciais de empresa, preço, unidade e recebíveis são conferidos antes da aplicação. A ferramenta não inventa empresa proprietária ou faz backfill de dados privados.

## Backup e segurança

O backup é gerado fora da área pública, com diretório privado e arquivos modo 0600. O helper recusa destinos diretos em frontend/logos. Ele usa leitura em transação, paginação de 500 registros e inclui estrutura/linhas de itens, historico_estoque, vendas, entradas_mercadoria e saidas_mercadoria. Faz SHA-256 do conteúdo original e confere a descompressão antes de liberar a preparação. O manifesto registra tabelas, contagens e hash.

Falha no backup impede o DDL. Nomes/valores de clientes ou registros não são impressos nos logs do script. O backup contém dados privados e não deve ser publicado. O arquivo é uma cópia de recuperação em NDJSON/GZIP, não um dump SQL restaurado automaticamente. Não há restauração automática sobre uma base ativa, pois isso poderia apagar transações posteriores.

O snapshot é anterior à migração. Não congela as operações legítimas que acontecem depois e não substitui backup contínuo/PITR do provedor. O diretório padrão do Render é temporário; guardar a cópia permanentemente ou usar diretório privado persistente continua necessário.

Não há mudança nos middlewares, filtros multiempresa, layouts, runtime de vendas/financeiro, conexões WhatsApp, credenciais ou armazenamento R2. A inspeção/DDL de infraestrutura incide sobre tabelas compartilhadas; os registros mantêm seus IDs, vínculos e empresas proprietárias.

## Arquivos entregues

| Arquivo | Alteração |
| --- | --- |
| backend/services/precisaoEstoque.js | Regras de compatibilidade e ampliação sem redução de capacidade |
| backend/services/backupPreparacaoEcommerce.js | Backup paginado, privado e conferido antes do DDL |
| backend/ecommerce/preparacaoBase.js | Planejamento de pré-requisitos e adições mínimas do checkout |
| backend/ecommerce/preflight.js | Aceita DECIMALs compatíveis mais amplos e orienta o novo comando |
| backend/scripts/preparar-granel.js | Auditoria de faixa/escala, preservação de formatos e backup no CLI |
| backend/scripts/preparar-ecommerce.js | Orquestração explícita com --preparar-base, sem iniciar o servidor |
| tests/ecommerce/preparacao.test.cjs | Testes novos de preparação e preservação |

Nenhuma dependência npm, arquivo do frontend ou model global foi substituído. O script usa as definições do e-commerce já instaladas no projeto.

## Testes

Regressão geral: **390 testes aprovados, zero falhas**, com concorrência de dois arquivos. Depois dos reforços finais de proteção do destino do backup, histórico populado e comparação de faixa, foram reexecutados os testes focados de preparação/granel.

Cinco testes novos verificam:

1. DECIMALs amplos são aceitos e o destino nunca reduz escala/faixa; tipos não suportados são rejeitados.
2. Preflight conserva o bloqueio de INTEGER e aceita DECIMAL(18,3) adequado.
3. Cenário legado real em SQLite com estoque/histórico DECIMAL(10,2), venda paga e colunas ausentes: backup gerado/conferido, migração, comparação dos saldos/preços/IDs/histórico/lojas e situação financeira após a operação. Campos fiscais históricos permanecem NULL. Segunda execução é idempotente. Depois, pedido online é confirmado com baixa de 0,250 kg (15 → 14,750), preservando a venda legada. As rotas reais /api/ecommerce/admin/indicadores e /api/ecommerce/admin/empresas retornam HTTP 200 e JSON válido.
4. Destino de backup inválido impede qualquer alteração de coluna, mantendo a estrutura anterior. Destino público é recusado.
5. Valor que seria arredondado é recusado pela auditoria antes de qualquer DDL.

A bancada usa models/services/rotas reais, HTTP local e banco SQLite isolado. O teste HTTP específico da preparação usa autenticação de teste; as regressões existentes cobrem autenticação e isolamento multiempresa. Os testes antigos de vendas, caixa, granel, importação, financeiro, planos, clientes/pets, IA e orçamentos também passaram no conjunto geral.

## Produção e limitações

Aplicar os arquivos e executar, no Shell do Render:

`node backend/scripts/preparar-ecommerce.js --preparar-base`

Não houve acesso, execução de DDL ou validação no TiDB real por esta sessão. A compatibilidade do código é Sequelize/MySQL, sem usar SQL exclusivo de SQLite para a preparação. Porém, testes em SQLite não provam a duração, permissões, limites de recursos ou comportamento de DDL da sua instância TiDB.

Alterações de tipos podem requerer reorganização de dados no TiDB e consumir recursos. Não é possível garantir impacto zero em produção. DDL não é uma transação única com rollback de todos os passos: se uma etapa falhar depois de outra concluída, preserve o log/backup e reavalie; a reexecução verifica o que já está preparado. Não restaure automaticamente tabelas sobre transações novas.

O processo não recalcula saldos nem marca documentos antigos como processados. Edições/estornos de estoque de documentos anteriores à atualização continuam sujeitos às verificações legadas que já exigiam conferência; nenhum histórico é presumido para contornar essa proteção.

Após sucesso, aguardar até 30 segundos do cache de disponibilidade e atualizar o Admin. A ativação comercial/publicação da loja continua sob as permissões existentes.

## Referências oficiais consultadas

- TiDB, MODIFY COLUMN: https://docs.pingcap.com/tidb/stable/sql-statement-modify-column/
- Render, persistência de disco: https://render.com/docs/disks
