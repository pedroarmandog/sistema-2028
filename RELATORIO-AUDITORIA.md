# PetHub — Relatório técnico de isolamento multiempresa

Data: 28/11/2026. Entrega local de código; sem acesso ao banco TiDB, logs ou configuração efetiva de produção. A imagem e o código foram usados como evidência do defeito, não como prova da autoria de registros antigos.

## Causas confirmadas no código

**Centros de resultado.** Havia duas fontes incompatíveis: JSON global em `centroRoutes` e tabela por empresa utilizada pela importação. A página de gerenciamento continha linhas e contagem de exemplo; seu JavaScript tinha `async async function`, impedindo a inicialização. O campo do produto mantinha cache de opções e tinha handlers duplicados de filtragem que podiam gravar a unidade em vez da descrição. Isso explica a divergência entre o gerenciamento e as duas opções do cadastro, sem provar que as linhas fixas fossem cadastros reais daquela empresa.

A correção usa `centros_resultado_empresa` em todas as operações. Gestão, edição de produtos e metadados de importação consultam a empresa autenticada; a seleção recarrega ao reabrir. Paginação e contagem usam os registros retornados. A desativação preserva vínculos e a renomeação atualiza o texto do centro nos produtos da própria empresa, em transação. A importação permite conservar vínculo anterior inativo ao atualizar o mesmo item, mas não utilizá-lo para uma nova associação.

**Grupos de clientes.** `GrupoCliente` não tinha empresa proprietária e o controller consultava/criava/editava/excluía globalmente. O índice único de nome também era global. O problema era estrutural no backend, não apenas um cache do navegador. A associação atual do cliente ao grupo é um texto (`grupo_cliente`), e não uma FK de ID: a solução respeita esse formato, valida nomes no catálogo da própria empresa e conta/renomeia vínculos apenas dentro dela.

## Outros achados e correções

| Achado confirmado | Correção |
|---|---|
| Cookie legado com ID de usuário sem assinatura podia autenticar | Exigência de JWT verificado; associação usuário–empresa relida no banco/cache com TTL curto |
| Claims de papel/empresa não bastavam para provar vínculo atual | Contexto derivado da autenticação e da associação real; papel local não concede acesso entre empresas |
| Usuários com criação/edição/exclusão sem autenticação em rotas antigas | Rotas autenticadas; gerenciamento local autorizado; contas de outra empresa inacessíveis; conta vinculada a várias empresas só é alterada pelo Admin central |
| Segredos JWT com fallback fixo no código | Fallback removido; configuração ausente falha fechada; credenciais ERP/Admin diferenciadas |
| Dados auxiliares globais: portes, raças, pelagens, boxes, agrupamentos, perfis, descontos, periodicidades e categorias financeiras | Empresa adicionada ao schema e CRUD filtrado; registros sem autoria ficam ocultos para usuários das empresas |
| Marcas/unidades/tipos de entrada/tags e bloqueios de itens em JSON compartilhado | Catálogo persistente por empresa; referências de medidas e tags genéricas são somente padrões globais imutáveis |
| Caixa/movimentos/pagamentos manuais com consultas por ID ou listas sem empresa | Filtros de empresa, autor forçado pela sessão e validação de cliente/pet/caixa relacionados |
| Pet, cliente e produto acessados por ID com exceções locais de “master” | Exceções removidas no contexto ERP; operações e includes relevantes filtrados pela empresa |
| Filtros salvos controlados pelo usuarioId enviado pelo frontend | Sempre usuário e empresa autenticados |
| Produtos: exclusão, debug de fornecedor e enriquecimento do fornecedor sem escopo | Consultas com empresa e referências validadas; SQL com parâmetros/escape |
| `/api/editar-produto` acessível sem JWT e sem empresa | Router autenticado, consulta por empresa e teste de API com três empresas |
| Vacinas globais e serviços devolvidos como lista demonstrativa | Autenticação e dados reais da empresa |
| Compras: consultas globais de fornecedor/estoque/DANFE, atualização com body podendo alterar dono, recriação em PUT sem registro próprio | Consultas da empresa, remoção de campos de propriedade do body e 404 para IDs inacessíveis; mesma implementação utilizada pelo source e dist |
| Fallback de compras em memória e respostas de persistência simulada | Removidos; falhas de persistência retornam erro, sem inventar documento |
| Exportações de produtos com itens de exemplo | Catálogo real da empresa nos endpoints JSON/GET PDF/POST PDF; seleção recebida só restringe registros próprios |
| Dashboard e relatórios com alguns enriquecimentos/includes indiretos por ID sem empresa | Consultas e relações reforçadas, incluindo agregação de periódicos |
| Recebíveis aceitavam cliente de outra empresa como referência | Cliente validado antes de criar/editar; leitura e mutação do recebível já filtradas no banco |
| Pausa/exclusão de lembrete recorrente sem proprietário e fallback para empresa 1 | Identificadores filtrados e contexto da empresa exigido; vínculo da mensagem verificado antes do envio |
| Contato do disparador consultado/atualizado apenas pelo ID do contexto | Mesmo ID deve pertencer à campanha e empresa em processamento |
| Endpoint de push ativo podia ser associado a outra sessão | Retorno 409, sem transferir a subscription ativa |
| UUID de dispositivo usado para encerrar sessões sem JWT e para reaproveitar/atualizar registro global | Encerramento exige JWT e hash do token; reaproveitamento valida usuário/empresa; heartbeat não toma posse pelo UUID |
| Impressora e modelo de etiqueta eram configurações globais | Preferências no catálogo da empresa autenticada; rotas e formatos preservados |
| Cache de API do PWA podia sobreviver à troca de sessão | APIs privadas somente pela rede; limpeza de caches legados da interface e reação à mudança de identidade |
| IA/portal com alguns relacionamentos indiretos consultados só por PK | Ciclo/fila/pet consultados também com empresa; credencial do tutor continua distinta da ERP |

O Admin central conserva o acesso global autorizado. Logos/catálogos publicados pela loja e referências genéricas intencionalmente públicas não são tratados como vazamento privado. Nenhuma liberação de dados depende apenas de localStorage ou de esconder linhas no frontend.

## Banco de dados

A migração adiciona `empresa_id` nullable a estas tabelas legadas, quando a coluna ainda não existe: `grupos_clientes`, `portes`, `racas`, `pelagens`, `boxes`, `agrupamentos`, `perfis_cliente`, `perfis_produto`, `descontos_relacoes`, `periodicidades`, `categorias_financeiras`, `movimentos_caixa`, `movimentacoes_caixa` e `user_filters`.

Adiciona índice por empresa; nos nomes de grupos/portes e nome+tipo de raça/pelagem, substitui unicidade global pela composição com empresa. Acrescenta `ativo` a `centros_resultado_empresa`; prepara essa tabela e as tabelas de importação existentes caso ausentes. Cria `catalogos_empresa` e `seguranca_legados`. Nenhuma coluna financeira, quantidade ou preço é convertida nesta entrega.

`NULL` é permitido apenas para preservar legados não atribuídos; os novos cadastros nas APIs exigem empresa positiva autenticada. Esses legados não são retornados por consultas de empresa. A migração salva cópias lógicas, recupera filtros apenas de usuários com um vínculo e movimentos/pagamentos apenas com pais compatíveis. Grupos são reconstruídos pelo nome usado no cliente, sem copiar os metadados globais. Marcas e unidades são reconstruídas somente de produtos próprios. Mapeamento manual usa os modelos listados no migrador, sem transferir registros que já têm dono.

A inspeção de envios antigos preserva uma cópia de filas inconsistentes e altera apenas sua elegibilidade para `cancelado`; um envio válido continua pendente. Não se altera o transporte, biblioteca, autenticação, sessão, reconexão ou algoritmo da fila do WhatsApp. A migração não executa mensagens.

Os arquivos completos alterados estão em `ARQUIVOS.md`; os hashes entregues e os hashes da cópia anterior estão em `MANIFESTO.json`. Os arquivos centrais `whatsappService.js`, `whatsappQueue.js`, `dashboard.html` e `dashboard.css` permanecem idênticos ao checkpoint anterior. Dependências e credenciais não são entregues nem substituídas.

## Evidências e testes

A suíte de regressão executou **288 testes, 288 aprovados e zero falhas**. Após o último ajuste de ordenação do mapa manual na migração, a suíte específica multiempresa foi novamente executada. Os logs completos estão em `TESTES-REGRESSAO.log` e `TESTES-MULTIEMPRESA.log`. Os testes novos em `tests/multiempresa` criam três empresas com dados diferentes, usuários reais do model e JWTs independentes. Usam HTTP local e o ORM real com SQLite em memória; somente conexão de banco e adaptadores de envio/armazenamento externos são substituídos. Testes da IA/e-commerce/portal preexistentes também usam laboratórios próprios e, em alguns casos, middleware de autenticação de teste; não devem ser confundidos com uma execução de produção.

| Evidência testada | Resultado observado |
|---|---|
| Grupos A consultados/editados/excluídos por B e C | 404, nenhuma alteração |
| Body com empresa_id de terceiro | Registro criado permanece na empresa autenticada |
| Mesmo nome de grupo em A/B/C | Permitido entre empresas; repetição na mesma empresa retorna 409 |
| Contagem/renomeação de grupo | Só os próprios clientes são contados/atualizados |
| Centro novo/renomeado/desativado | Própria empresa, vínculo preservado, inativo fora de novas escolhas |
| Produto/cliente/pet de terceiro com usuário Acesso Total | Operação bloqueada |
| Pet legado com tutor de outra empresa | Consulta não devolve o tutor nem o pet inconsistente |
| Financeiro, recebíveis, indicadores e exportações | Dados exclusivos da própria empresa nos cenários testados |
| JWT falso quanto à associação, cookie de ID, criação anônima de usuário | 401 |
| Admin legítimo versus credencial ERP | Admin consulta três empresas; ERP não acessa a rota administrativa |
| Arquivo privado | Dono acessa; B retorna 404; anônimo retorna 401; adaptador de armazenamento não é consultado na busca de referência estrangeira |
| Mensagem sem empresa ou com tutor/pet estrangeiro | Validação rejeita; nenhum envio externo executado |
| Subscription, impressora e etiqueta | Sem transferência de subscription; configurações privadas |
| Compras por ID/chave/DANFE | B/C não consultam, editam ou excluem entrada de A; edição não transfere dono |
| Schema antigo sem empresa e índice global | Coluna adicionada, registros preservados e unicidade por empresa |
| Migração repetida, grupo órfão e fila inconsistente | Sem duplicação de grupo recuperado; órfão preservado; envio inconsistente copiado e bloqueado |
| Interface/paginação/centros | Contagem real, texto escapado, clique no ícone pagina, opções recarregadas |
| PWA offline | Retorno 503; não consulta cache com dados de uma sessão anterior |

A varredura automatizada inventariou 927 arquivos de código/documentação de frontend/backend/testes, 200 arquivos com chamadas de rota/ORM, 683 declarações de rota/middleware e 1.787 chamadas ORM/SQL. Isso é um inventário textual, **não prova de segurança de cada chamada**. A revisão funcional por módulo está em `MATRIZ-AUDITORIA.md`. A validação sintática dos JS/CJS alterados consta em `VERIFICACAO-SINTAXE.json`.

## Pendências e limites explícitos

- Não houve consulta a produção, logs históricos, auditoria de acessos ou histórico Git; não é possível quantificar os registros realmente expostos, seus proprietários ou quem os acessou. O código antigo permitia retorno global, mas não prova exploração.
- Não foi executada a migração no TiDB/Render. SQL JSON, DDL, índices, volume, concorrência e tempos de bloqueio precisam de homologação na cópia real. SQLite não substitui essa validação.
- Não foi feito backup do banco remoto nem deploy. Ambos precisam seguir o procedimento de entrega.
- A remoção de dados globais das respostas pode fazer catálogos antigos parecerem vazios até a revisão do proprietário. Isso é contenção, não exclusão. Não copie o mesmo JSON para todas as empresas.
- A recuperação automática não reconhece autoria de todos os cadastros órfãos ou customizações JSON. Impressora/etiqueta antigas precisam ser configuradas novamente por empresa. Centro usado no produto preserva seu vínculo; exemplos HTML não são migrados como dados reais.
- Há cache curto de vínculo de usuário (10 segundos) no middleware; invalidação foi corrigida, mas não se afirma revogação instantânea em todos os processos/instâncias.
- Não houve envio real via WhatsApp, chamada real à OpenAI/Meta, leitura de bucket R2 de produção, teste de push no aparelho nem teste invasivo com clientes ativos. Também não foram verificadas políticas públicas/ACL do bucket Cloudflare: o teste comprova o serviço HTTP/ownership local, não a configuração externa do bucket.
- O source antigo de compras contém serviços Prisma não roteados após a consolidação no runtime. A revisão desses arquivos não equivale a testar outro servidor que alguém venha a montar diretamente com eles. Não os exponha como implementação alternativa.
- A entrada legada ainda possui trechos de ajuste de estoque que capturam erros por item fora de uma transação única. Isso é risco de consistência preexistente, não uma prova de vazamento remanescente corrigido nesta entrega. A cobertura aqui valida isolamento; a homologação de importação XML/finalização/rollback precisa de revisão específica antes de afirmar atomicidade completa.
- Há endpoints de geração de documentos que recebem os dados apresentados pelo próprio usuário (por exemplo, linhas de comissão/entrada). Isso não consulta dados de terceiros, mas não transforma o PDF em documento fiscal autenticado nem garante a veracidade de todos os valores enviados pelo usuário.
- A inspeção estática e os cenários executados não substituem um pentest exaustivo de todas as combinações de rotas, perfis, sessões e serviços externos. Não se declara o sistema completamente seguro.
