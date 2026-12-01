# PetHub Connect — relatório técnico

Data: 01/12/2026. Estado: implementado e validado localmente; deploy e homologação externa pendentes.

## Arquitetura e escopo

O módulo fica em `backend/connect`, instalado pelo `backend/app.js` antes do CORS e do logger globais do ERP. Ele trata somente seus caminhos, com parser, limites, autorização e CORS próprios. As APIs anteriores continuam com seus middlewares existentes. Os modelos novos são definidos na primeira requisição do módulo, depois do bootstrap do ERP, evitando sua inclusão no `sequelize.sync()` antigo.

Usa o SDK oficial `@modelcontextprotocol/sdk` 1.32.2, com transporte Streamable HTTP sem sessão de transporte persistente e respostas JSON. Cada requisição possui seu servidor/transport SDK, encerrado ao fechar a resposta. Não há um segundo servidor, conexão direta da IA ao banco, subprocesso de SQL ou executor de código.

Os dados vêm das tabelas e estruturas reais já existentes, através do Sequelize compartilhado. Projeções e identificadores permitidos ficam no catálogo. O SQL é gerado pelo query generator do Sequelize; nunca é recebido do cliente. Somente as novas consultas SELECT recebem a dica fixa `MAX_EXECUTION_TIME(3000)` no dialeto MySQL/TiDB. Não há SET global ou mudança da sessão SQL compartilhada.

A inspeção cobriu montagem do app, autenticação ERP/Admin, permissões atuais, vínculos de usuários, models/fontes operacionais, cálculos de contas a pagar, módulos Planos/E-commerce/Portal, montagem da sidebar e navegação administrativa. Isso não equivale a uma auditoria independente de todos os endpoints do ERP.

## Autorização

- Descoberta RFC 9728 em `/.well-known/oauth-protected-resource/mcp` e alias na raiz.
- Metadados do servidor OAuth em `/.well-known/oauth-authorization-server`.
- Registro dinâmico em `/oauth/register`, para cliente público (`token_endpoint_auth_method=none`).
- Authorization Code com PKCE S256; `resource`, redirect exato e `state` obrigatórios. Não aceita callback HTTP, IP literal, localhost, usuário/senha na URL, fragmento ou wildcard.
- `/oauth/authorize` cria um pedido temporário e encaminha para `/integracoes/autorizar.html`.
- A autorização autenticada usa o `authUser` existente. A empresa é exclusivamente a empresa validada na sessão. O corpo não pode escolher empresa ou usuário.
- A página de consentimento mostra nome declarado pelo cliente, domínio de retorno, empresa e módulos. As caixas começam desmarcadas. Não presume que o nome declarado identifique um parceiro oficialmente verificado.
- Consentimento não pode ser enquadrado em iframe e tem CSP restrita à própria origem. As novas operações de gestão exigem cabeçalho próprio e validam Origin quando presente.
- Código válido por 2 minutos, pedido por 10 minutos, access token opaco por 15 minutos, refresh por 30 dias por emissão com rotação. Refresh depende de `offline_access` solicitado. Não usa JWT do ERP como token MCP.
- Tokens e códigos são armazenados somente como SHA-256. Emissor e audiência são persistidos e validados contra a origem/recurso configurados. A configuração não deriva de Host enviado pelo cliente.
- Troca de código e refresh usam transação e atualização condicional. Reutilização revoga a autorização inteira. Cada autorização é independente das demais.
- Revogação, desativação do usuário, perda de vínculo com a empresa, bloqueio da empresa e permissões atuais são verificadas no banco. Não há cache de autorização concedendo acesso após revogação. Antes de devolver dados, o serviço verifica novamente a autorização.

A autorização OAuth é independente da sessão de navegação do ERP; logout do navegador não substitui revogar uma autorização da IA.

## Permissões e isolamento

Os escopos são a interseção entre módulos habilitados para a empresa, consentimento individual e permissões atuais do usuário. O mapeamento utiliza os identificadores efetivos do PetHub (inclusive as variantes com ponto e dois-pontos documentadas no projeto).

Administrador com restrições explícitas também respeita essa lista. Usuário comum sem permissões não recebe acesso por fallback legado. Papel administrativo exato com lista genuinamente vazia segue o acesso administrativo existente; objeto de permissões inválido não concede acesso. O escopo financeiro é conservador: requer permissão ampla de financeiro/relatórios; uma permissão exclusiva de um submódulo não libera todo o financeiro.

Todas as consultas têm `empresa_id` ou `empresaId` fixado a partir da autorização. Registros com empresa nula ficam excluídos. Tabelas sem coluna de empresa falham fechadas com erro de preparação, sem fallback para consulta global.

As relações expandidas são predefinidas e também filtradas por empresa; sua expansão exige permissão no módulo de destino. Relações existentes cruzadas/inconsistentes geram erro controlado. IDs de itens embutidos em snapshots só são projetados como IDs de produto quando confirmados na empresa; históricos sem identificação confirmável retornam ID nulo, preservando os valores documentais.

Não são expostos tabelas de usuários/admins, senhas, hashes, tokens, certificados, configurações fiscais secretas, credenciais bancárias, variáveis de ambiente, arquivos de infraestrutura ou referências privadas do R2. Documentos pessoais, contatos, endereços e prontuários também não estão nas projeções iniciais. O Connect não cria rotas para baixar arquivos privados.

## Ferramentas e dados

Até 33 ferramentas: catálogo; consulta genérica; consulta analítica; 30 consultas específicas. As ferramentas têm esquemas de entrada, `additionalProperties=false` e anotações de somente leitura. O backend repete a validação; as anotações não substituem segurança.

Os conjuntos são:

| Área | Conjuntos |
|---|---|
| Relacionamento | clientes, pets, grupos_clientes |
| Itens | produtos |
| Planos | planos, contratos, consumos_planos, relatorios_atendimento, historico_planos |
| Atendimento | agendamentos, profissionais, solicitacoes_app, vacinas |
| Comercial | vendas, orcamentos |
| Financeiro | pagar, receber, centros_resultado |
| Caixa | caixas, movimentos_caixa |
| Compras | compras, fornecedores |
| Marketing | campanhas, envios, logs_envio, lembretes, lembretes_produtos |
| E-commerce | pedidos_ecommerce, catalogo_ecommerce |
| Fiscal | fiscal |

O catálogo informa campos presentes, filtros de período, relações, métricas permitidas e módulos indisponíveis. Colunas opcionais ausentes são indicadas como limitação; ausência de estrutura essencial não vira lista vazia fictícia.

Listagens retornam período, horário UTC da consulta, referência monetária BRL quando aplicável, fuso de período Brasília, quantidade e paginação. Datas com hora usam limites explícitos de Brasília; DATEONLY usa o calendário sem conversão UTC indevida.

A camada analítica permite contagem, soma, média, mínimo e máximo de campos numéricos autorizados, com até duas dimensões. Para cruzamentos, a IA utiliza relações autorizadas ou consultas consecutivas e percorre a paginação. Não há JOIN livre, expressão matemática/SQL arbitrária, nem construtor de fórmulas executáveis.

Contratos fornecem snapshots dos serviços contratados/consumidos/restantes; planos fornecem os serviços incluídos. Vendas/orçamentos retornam projeções dos totais e itens armazenados, sem JSON livre. Contas a pagar reutilizam `contasPagar.financeiro` para saldo e baixa parcial. Valor de contrato, total de venda e valor recebido não são apresentados como métricas equivalentes. A integração não inventa lucro líquido, custo histórico ou reconhecimento contábil inexistente.

Não há gerador próprio de PDF/Excel e não há chamada paga à API de IA. A plataforma externa interpreta e produz o relatório conforme seus próprios recursos.

## Interface e controles administrativos

Integrações fica depois de Configuração na sidebar compartilhada. Um script DOM idempotente cobre páginas com sidebar embutida, sem consultar APIs ou alterar módulos anteriores. A Central tem cartões, instruções, autorizações, redução de escopos, revogação, histórico, exemplo copiável e teste da autorização real existente.

O teste do painel valida o catálogo com aquela autorização no PetHub; não simula uma sessão remota já conectada ao ChatGPT/Claude. Os estados exibem autorização e última consulta, sem prometer conexão persistente.

O Admin global ganha um link próprio e usa `authAdmin` existente, podendo listar empresas, habilitar/desabilitar, selecionar módulos e definir limite. Contagens são agrupadas no banco, evitando uma consulta de contagem por empresa. Não foi criada cobrança nem alterado plano comercial.

## Desempenho e retenção

- 25 registros por página por padrão, máximo 100; offset máximo 10.000. Para volumes maiores, particione por filtros/períodos.
- Período padrão de 90 dias para conjuntos com data; máximo de 2 anos por consulta. Consultas de IDs podem recuperar históricos específicos.
- Resposta máxima de 256 KiB; no máximo 2 expansões e 200 IDs de itens relacionados por página.
- Análises limitam saída a 100 grupos e indicam existência de grupos adicionais.
- Até 2 requisições MCP simultâneas por processo, para preservar o pool do ERP.
- Cotas persistidas de 60 consultas/minuto por usuário e por conexão; limite da empresa configurável entre 1 e 600 (padrão 120). Descoberta/registro possuem limites em memória próprios; o registro permite 10/min por endereço remoto e 60/min globais por processo.
- Só metadados de estrutura são cacheados por 5 minutos. Não existe cache compartilhado de registros ou resultados.
- Auditoria armazena ferramenta, autorização/usuário/empresa, resultado, duração e quantidade; não armazena argumentos, respostas ou tokens.
- Retenção técnica de auditoria: 90 dias. A manutenção roda após 60 segundos da inicialização lazy e a cada 24 horas enquanto o processo estiver ativo. Pode ser executada manualmente com `node backend/scripts/manter-connect.js`.
- A manutenção remove somente auditorias antigas e pedidos/códigos/tokens/cotas expirados das tabelas Connect, com até 10 lotes de 1.000 registros por tabela por execução. Acúmulos maiores exigem repetir o comando; reinícios frequentes ou banco indisponível podem adiar limpeza.

A autenticação é verificada de forma conservadora, por isso cada consulta também gera leituras de permissões e gravações de cotas/auditoria. A carga adicional pode consumir quota do TiDB. Não foi contratado serviço externo.

## Banco, dependências e deploy

8 tabelas novas: `connect_config`, `connect_cliente`, `connect_pedido`, `connect_conexao`, `connect_codigo`, `connect_token`, `connect_auditoria`, `connect_limite`.

Índices cobrem empresa/usuário, conexão, expiração e busca única dos hashes. Campos de empresa e usuário das autorizações são obrigatórios. Pertencimento e relações são validados pela aplicação; não se alteram constraints/tabelas existentes do ERP.

`preparar-connect.js` cria somente tabelas próprias ausentes usando sync sem force/alter, valida tabelas já existentes e pode ser repetido. Não é migração transacional única: DDL parcialmente concluído permanece em caso de erro. O procedimento inclui backup prévio pelo operador e preservação dos dados para rollback de código.

Dependência nova: SDK oficial 1.32.2, com package/lock isolados em `backend/connect`. `npm ci` desse prefixo foi validado; auditoria npm do pacote retornou zero vulnerabilidades na consulta feita durante a implementação. Isso não certifica as dependências antigas da raiz.

`CONNECT_ORIGIN` é a única variável nova obrigatória. Não muda JWT_SECRET, JWT_USER_SECRET, ECOMMERCE_SECRET, chaves de sessão WhatsApp ou R2.

Siga o LEIA-PRIMEIRO para build, preparação, ativação e rollback. O endpoint canônico é `https://pethub-api-wdna.onrender.com/mcp`. Abrir o painel e configurar o cliente na mesma origem canônica evita ambiguidades de cookies/recursos OAuth.

## Testes e evidências

16 testes novos passaram em Node 24:

1. Admin global controla add-on e usuário ERP não recebe poderes globais.
2. Legado sem permissão e administrador restrito não ganham módulos extras.
3. Bootstrap é inerte para ERP, falta de configuração afeta só Connect e consentimento tem proteção contra iframe.
4. SQL MySQL/TiDB gerado tem isolamento, escaping, paginação e hint local de timeout; esse teste não executa em um TiDB real.
5. HTTP/OAuth PKCE com três empresas, três credenciais independentes e cliente oficial MCP, incluindo initialize, tools/list e tools/call.
6. Descoberta, PKCE incorreto, redirect inválido, audiência e replay de código.
7. Refresh com rotação e revogação da família em reutilização.
8. Remoção de permissões/vínculo, módulo desativado e expiração.
9. IDOR de conexões, escrita, SQL livre, campos secretos e origem hostil.
10. Migração idempotente e tabela legada sem empresa falhando fechada.
11. Consultas com dados reais do banco de testes e comparação do saldo com a função financeira do ERP.
12. Paginação, busca com tentativa de SQL Injection e limites.
13. Redução de escopos e retenção sem alterar cadastros.
14. Smoke das 30 projeções com definições reais de models do ERP, Planos, Portal, Fiscal e E-commerce.
15. Central DOM usa APIs reais locais para instruções, validação e revogação.
16. Menu global é idempotente e aparece após Configuração.

Fixtures usam SQLite em memória, usuários/JWTs reais de teste e dados distintos por empresa. Não utilizam o TiDB real nem retornos de negócio simulados no servidor entregue. O fluxo OAuth foi conduzido por requisições HTTP de teste; a comunicação MCP foi validada com o cliente oficial SDK. Não foi testada a UI real do ChatGPT/Claude.

Regressão ampla: **421 executados, 420 passaram, 1 falha preexistente**. A falha é `instalador preserva dependências existentes, cria backup e é idempotente` em `tests/pethub-ia-ui.test.cjs`: o instalador antigo só aceita dois hashes antigos de whatsappService.js e rejeita a correção de QR entregue anteriormente. A mesma falha foi reproduzida contra cópia dos arquivos anterior à implementação Connect. O hash do serviço WhatsApp permaneceu idêntico ao ZIP da correção anterior. O instalador e o WhatsApp não foram alterados para contornar o teste.

Passaram os cenários executados dos demais módulos: autenticação, empresas, isolamento, cadastros, itens/importação/granel, financeiro/contas a pagar, Planos, agenda/taxidog, estoque, E-commerce, Portal, IA/WhatsApp, instâncias/disparador e relatórios. Isso não demonstra que toda operação de produção ou dispositivo real foi testada.

Verificações de sintaxe dos arquivos novos e app.js passaram. O CSS possui adaptação para telas pequenas, mas não houve teste em aparelho físico nem comprovação de renderização visual em navegador móvel real.

## Pendências e limites antes da comercialização

- Publicar os arquivos, instalar o prefixo, preparar as tabelas e habilitar uma empresa de homologação.
- Testar consentimento, renovação, revogação e consultas pelas contas reais de ChatGPT/Claude disponíveis. Plano/política da plataforma, conectividade HTTPS, DCR e comportamento real dos clientes ainda precisam dessa homologação.
- Executar validação de banco TiDB em homologação, sobretudo índices, datas, timeout e consultas dos módulos efetivamente habilitados; os testes de integração de banco usaram SQLite.
- Histórico do painel mostra até 100 registros recentes por vez; a API de auditoria permite offset. Registros operacionais têm paginação própria e limites explícitos.
- Os relatórios de atendimento expostos inicialmente são metadados operacionais; não disponibilizam texto clínico, fotos, PDFs ou comprovantes privados. Outras projeções também são deliberadamente mínimas. Novos campos sensíveis exigem revisão explícita.
- Clientes que exijam client_secret, metadata document como client_id sem DCR, callback local, transporte stdio ou acesso sem resource/state não estão cobertos.
- O módulo não fornece um executor universal de consultas, métricas contábeis inventadas ou JOIN arbitrário. Análises entre módulos usam relações autorizadas e composição de consultas.
- A origem canônica é única; alterar esse domínio exige nova autorização para tokens com audiência antiga.
- A falha preexistente do instalador legado da IA continua registrada; esse instalador não faz parte do procedimento Connect.

Nenhuma alteração de produção, sessão real, mensagem de WhatsApp, contratação externa ou dado cadastrado foi realizada durante esta implementação. Não se declara o sistema inteiro seguro nem o módulo homologado em plataformas externas apenas com testes locais.

## Referências oficiais consultadas

- MCP Authorization: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- SDK oficial: https://github.com/modelcontextprotocol/typescript-sdk
- ChatGPT: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- Claude: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- TiDB timeout/hints: https://docs.pingcap.com/tidb/stable/optimizer-hints/

A documentação atual do ChatGPT descreve Plugins para conexões personalizadas e condiciona disponibilidade a plano/permissões. As instruções não prometem suporte universal a todas as assinaturas. Claude documenta conexão remota a partir de sua infraestrutura; o endpoint precisa estar acessível por HTTPS público na porta padrão.

## Arquivos da entrega

Existentes modificados: `backend/app.js`, `frontend/sidebar-component/sidebar.html` e `frontend/painel-admin/admin-dashboard.html`.

Novos arquivos de execução: `backend/connect/index.js`, `seguranca.js`, `modelos.js`, `servico.js`, `catalogo.js`, `consultas.js`, `ferramentas.js`, `rotas.js`, `package.json` e `package-lock.json`; `backend/scripts/preparar-connect.js` e `manter-connect.js`; `frontend/integracoes/index.html`, `admin.html`, `autorizar.html`, `ui.js`, `menu.js`, `estilos.css` e `connect.svg`.

Testes novos e seus manifestos ficam em `tests/connect`. A entrega também inclui três helpers de testes existentes, sem mudança de comportamento, para permitir reprodução. `ARQUIVOS-SHA256.json` enumera os arquivos de código; `evidencias-testes` guarda saídas das validações. O diff dos três arquivos existentes é somente para revisão, não um instalador.

A versão exata atualmente publicada no Render não foi recuperada/comparada ao pacote. Se houve alterações paralelas nos três arquivos existentes, elas precisam ser preservadas ao incorporar esta entrega.
