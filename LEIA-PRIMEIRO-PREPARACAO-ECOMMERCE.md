# PetHub — Correção da preparação do E-commerce

O erro foi causado pela verificação do formato do estoque antes da criação das tabelas do canal online. O validador antigo exigia exatamente DECIMAL(15,3), mesmo quando um DECIMAL mais amplo já era compatível. Quando a estrutura é realmente insuficiente, é necessário prepará-la no banco — copiar arquivos sozinho não conclui essa etapa.

## Como atualizar

1. Guarde uma cópia dos arquivos atuais que serão substituídos.
2. Extraia o ZIP e copie a pasta `backend` para a raiz do projeto, onde fica o package.json. Mescle as pastas e substitua os arquivos correspondentes. Não apague sua pasta backend inteira.
3. Publique o commit e faça o deploy no Render.
4. No Shell do Render, execute na pasta principal do projeto:

```sh
node backend/scripts/preparar-ecommerce.js --preparar-base
```

A sequência será: auditar estrutura/valores → gerar e conferir backup → preparar somente o necessário → validar novamente → criar as tabelas do e-commerce.

Quando aparecer **“E-commerce: … tabelas preparadas”**, aguarde 30 segundos e atualize o Admin Dashboard com Ctrl + F5.

Se o comando terminar com erro, guarde a saída e os backups. O script interrompe a preparação quando encontra valores que poderiam ser arredondados, campos essenciais ausentes ou falha no backup. Não declara sucesso sem concluir a validação.

## Preservação dos dados

- Mantém DECIMALs já compatíveis, incluindo formatos mais amplos.
- Quando precisa ampliar a estrutura, preserva a escala/faixa já existente.
- Valida os valores antes de converter; não arredonda ou trunca silenciosamente um saldo incompatível.
- Preserva nulidade/defaults dos campos de quantidade e não recalcula os saldos.
- Reutiliza a migração de granel existente e acrescenta marcadores ausentes sem presumir que vendas antigas já tiveram seu estoque processado.
- Acrescenta somente os campos de checkout ausentes em vendas. Os campos fiscais novos ficam NULL no histórico; não mudam a situação financeira nem ativam emissão de notas.
- Não muda as regras de venda, layouts, autenticação, sessões de WhatsApp ou integração de imagens.

A atualização é repetível: colunas e formatos já preparados não são recriados/reduzidos.

## Backup

Antes de qualquer DDL da preparação da base, é criado um arquivo privado `.ndjson.gz` e um manifesto `.json`, com conferência de SHA-256 do conteúdo. Se o backup não puder ser gravado ou conferido, as alterações não começam.

O caminho aparece no Shell. Por padrão fica em `backups-ecommerce`, fora do frontend. São cópias das cinco tabelas de origem envolvidas, com seus registros e estrutura. Não coloque esses arquivos no frontend, em logos ou em um repositório público.

**Guarde uma cópia em armazenamento privado permanente antes de outro deploy/reinício.** O armazenamento local padrão do Render é temporário. Se você já tiver um diretório privado persistente, pode indicar seu caminho pela variável `PETHUB_BACKUP_DIR` antes da execução. O script não envia backups ao bucket de imagens R2.

Referência: https://render.com/docs/disks

## Validação e operação

390 testes aprovados na regressão geral. Após os reforços finais de backup e auditoria, os testes de preparação/estoque foram executados novamente, incluindo preservação de histórico, pedido confirmado com baixa de estoque e HTTP 200 nos endpoints de indicadores/empresas do Admin.

**Não foi executada alteração no seu TiDB de produção.** Alterar tipos no banco pode exigir reorganização de dados; não é possível prometer ausência absoluta de impacto antes da execução na sua base. Faça esta preparação em um horário de menor movimento e preserve o backup. O script não precisa parar o servidor ou iniciar WhatsApp/rotinas de mensagens.

Referência: https://docs.pingcap.com/tidb/stable/sql-statement-modify-column/

Não há instalador Windows, alteração no package.json ou nova biblioteca npm nesta entrega. A pasta `tests` é opcional e serve para manter as regressões no repositório.
