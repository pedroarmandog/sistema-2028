# Relatório técnico — correção de clientes no cadastro de pets

Data: 29/11/2026.

## Causa raiz confirmada

O log enviado do Render mostra repetidamente `MODULE_NOT_FOUND` para `../services/codigosComerciais/servico`, chamado de `exports.getAllClientes` no controller de clientes. A consulta HTTP GET `/api/clientes`, usada para preencher os tutores na tela de cadastro de pets, interrompia o processamento tentando importar esse arquivo ausente. A chamada ocorria mesmo sem um termo de pesquisa. A investigação não identificou erro cadastral de um tutor ou pet como causa dessa exceção.

Trata-se de incompatibilidade entre os arquivos publicados: controller com referência à funcionalidade adicional e ausência do respectivo serviço. Não foi necessário alterar tabelas para resolver essa exceção.

## Correção implementada

1. Incluídos os arquivos completos já existentes do serviço de códigos comerciais (`servico.js`, `catalogo.js`, `modelos.js`) para repor a dependência ausente. Não foi incluída nem executada a migração de numeração, não há substituição de models/index.js e nenhuma chave de negócio é renumerada por esta entrega. `paraModel` fornece a API de compatibilidade quando o serviço não foi instalado na conexão. Somente importar esses arquivos não executa migration, define tabelas ou instala hooks.
2. O controller de clientes passou a reutilizar o mecanismo de busca opcional já empregado na listagem de itens. Sem busca não importa o serviço adicional; com busca, trata ausência de arquivo/API/tabelas auxiliares e mantém a consulta básica.
3. O helper existente ganhou um argumento opcional de categoria, com padrão `itens`, preservando seus chamadores anteriores. Os controllers informam `clientes` ou `pets` quando necessário.
4. Corrigida a mesma dependência obrigatória na pesquisa de pets. A ampliação pelo código comercial acontece somente no predicado textual; filtros de tutor e empresa ficam fora da expressão OR.
5. A listagem de pets mantém uma validação explícita de empresa no contexto autenticado. Não se aceita empresa fornecida no corpo/query para substituir o contexto do token.
6. Acrescentado diagnóstico opcional, somente leitura, executando o controller com predicado falso e limite zero para não retornar registros. Não migra tabelas nem cria pets/códigos durante o diagnóstico.

As operações de gravação de pets/clientes, os IDs existentes, autenticação, permissões, saldos, imagens, layout e integrações não foram alterados. Falhas reais na consulta principal do banco continuam gerando erro; não há resposta vazia falsa para ocultar indisponibilidade.

## Arquivos de aplicação entregues

| Arquivo | Finalidade |
| --- | --- |
| backend/controllers/clienteController.js | Retirar a dependência obrigatória do módulo opcional na listagem de tutores |
| backend/controllers/petController.js | Compatibilidade na pesquisa e preservação explícita de filtros de tutor/empresa |
| backend/services/buscaItens.js | Reutilização da busca tolerante a ausência do recurso adicional, por categoria |
| backend/services/codigosComerciais/servico.js | Reposição do arquivo ausente, versão existente e testada |
| backend/services/codigosComerciais/catalogo.js | Dependência interna do serviço reposto |
| backend/services/codigosComerciais/modelos.js | Dependência interna do serviço reposto; importação não executa migração |
| backend/scripts/diagnosticar-cadastro-pet.js | Diagnóstico opcional sem retorno de dados dos clientes |

Arquivos de teste: `tests/cadastro-pet-clientes-regressao.test.cjs` e `tests/multiempresa/fixture.cjs`. A fixture recebeu simulação explícita de módulos ausentes e suporte ao agendamento setImmediate já utilizado pelos controllers; isso não faz parte do runtime de produção.

## Reprodução e testes

Antes da correção, os dois primeiros testes novos reproduziram HTTP 500 quando a API opcional estava ausente/incompatível ou as tabelas auxiliares falhavam. Após a correção, passaram. Após receber o log de produção foi adicionado o cenário específico em que a importação lança `MODULE_NOT_FOUND`, como no Render.

Resultado final: **375 testes aprovados, zero falhas, zero testes ignorados** na regressão geral. Os seis cenários novos incluem:

- Listagem e pesquisa de clientes em três empresas com JWTs independentes e API opcional incompatível.
- Falha em tabelas auxiliares não impede a pesquisa básica de clientes/pets.
- Listar tutores, criar pets e reler os registros persistidos em três empresas; `empresa_id` adulterado no corpo não altera o proprietário.
- Tutor de outra empresa é rejeitado e não produz gravação.
- Busca comercial disponível continua sendo usada; resultados não ultrapassam empresa nem tutor filtrado.
- Falha da consulta principal do banco continua retornando erro, sem lista vazia artificial.
- Ausência exata do arquivo do log (`MODULE_NOT_FOUND`) tratada na listagem e nas pesquisas das três empresas.

A contagem acima agrupa cadastro e rejeição do vínculo em um mesmo teste. São seis testes automatizados novos, com várias verificações por cenário.

Os testes usam HTTP real, banco SQLite isolado com models/controllers reais e tokens separados. Falhas de módulo/tabela são injetadas deliberadamente para simular o deploy incompleto, sem utilizar dados reais de clientes. A regressão inclui códigos comerciais, clientes/pets, isolamento multiempresa, itens, autenticação, e-commerce, financeiro, importação, granel, agenda, planos e pacotes, IA e relatórios.

## Erro separado do e-commerce

O mesmo trecho do Render informa HTTP 503 porque a migração do e-commerce não foi executada. Essa é uma condição distinta, respondida pelo router do e-commerce. Ela não explica o `MODULE_NOT_FOUND` do controller de clientes. A entrega não altera disponibilidade, liberação comercial ou schema do e-commerce.

## Deploy e limites

Copiar os arquivos completos mantendo os caminhos, publicar e fazer deploy do backend no Render. Não há migration, alteração de coluna ou nova dependência npm exigida para corrigir o erro confirmado. O script de diagnóstico não é obrigatório para aplicar a correção.

Não houve acesso nem alteração no banco TiDB de produção; o deploy e a verificação do endpoint publicado após a atualização ainda precisam ocorrer. A causa em produção está confirmada pelo log fornecido, e a correção foi validada na bancada descrita. A validação não declara auditoria integral de todos os possíveis erros do sistema.
