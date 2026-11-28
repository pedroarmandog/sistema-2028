# PetHub E-commerce v1 — relatório técnico

Data: 28/11/2026. Entrega local de código e arquivos completos, sem deploy em produção.

## Resultado e alcance

Implementados dois modelos selecionados exclusivamente pelo Admin: loja com catálogo/carrinho e site institucional com foco em marca e serviços. Ambos usam a mesma aplicação, banco e estruturas existentes do PetHub. A implementação está conectada a models, transações e rotas; as verificações locais passaram. A liberação comercial em produção ainda depende da homologação no Render/TiDB/R2 reais descrita neste documento.

O ZIP contém fontes completos e assets minificados. Não é um aplicador, patch executável para Windows ou cópia de todo o projeto. A relação exata dos arquivos novos e dos nove arquivos existentes alterados está em `ARQUIVOS.md`.

## Auditoria da base e reaproveitamento

Foram inspecionados o ponto de entrada Express, models Sequelize, autenticação de usuário e Admin, vínculo Empresa/EmpresaPainel, permissões, cadastro de itens, precisão monetária e fracionada, movimentação de estoque, vendas, recebíveis, mídias, notificações e integração com o portal de clientes.

Já existiam e foram reaproveitados:

- Produtos e serviços por empresa; estoque e histórico em precisão fracionada.
- Calculadoras compartilhadas de quantidade e moeda; arredondamento monetário em centavos.
- Serviço de movimentação de estoque com transações.
- Venda, ContaReceber e emissão fiscal independente.
- Sessões do ERP e do Admin, permissões e identificação da empresa.
- Serviço de mídia com Cloudflare R2, validação de conteúdo, compressão e deduplicação por empresa.
- Infraestrutura de push e sons do portal.
- Agendamento pelo PetHub Cliente e seu fluxo de aprovação.

Não foi criado outro servidor, processo persistente, serviço de WhatsApp, banco ou projeto de hospedagem. O ponto de entrada continua `backend/app.js`.

## Arquitetura

| Parte | Responsabilidade |
| --- | --- |
| `backend/ecommerce/index.js` | Instalação no Express, roteamento por domínio, assets, bloqueio das rotas ERP em domínios de lojas e controle do contrato somente e-commerce. |
| `modelos.js` / `preflight.js` | Tabelas exclusivas do canal e verificações de compatibilidade da base antes da migração. |
| `servico.js` | Contratação, publicação, catálogo, preços, reservas, pedidos e transições comerciais. |
| `estoque.js` / `financeiro.js` | Proteção de reservas e integração transacional com estoque, vendas e recebíveis existentes. |
| `http.js` | APIs públicas, do gestor e do Admin; autenticação, limites e respostas JSON. |
| `contas.js` | Contas de consumidores isoladas, perfil, endereços, favoritos, histórico e recuperação de senha. |
| `dominios.js` | Prova TXT, HTTPS e origem da aplicação; vínculo e revogação de domínios. |
| `render.js` | HTML renderizado no servidor, dois modelos, metadados e navegação. |
| `relatorios.js` | Indicadores e relatórios por empresa e período. |
| `frontend/ecommerce` | Loja, painel, integração com o ERP/Admin, estilos e assets originais. |

As publicações referenciam os produtos existentes e identificam o canal `loja`. O marketplace futuro não foi implementado, não recebe dados e não cobra comissão. A estrutura conserva identificação de canal e preço próprio sem duplicar o cadastro mestre do produto.

## Funcionalidades entregues

### Admin e contratos

Coluna **E-commerce** nas tabelas existentes do Admin; ativação, suspensão, desativação, reabertura da configuração, slug único, contrato ERP/E-commerce/ambos e modelo escolhido apenas pelo Admin. A criação é idempotente e deixa a loja em configuração.

A aba **PetHub E-commerce** mostra a gestão centralizada com paginação e indicadores reais de lojas e pedidos. Há configuração inicial de identidade, upload de logo/favicon, publicação, auditoria, cópia de link e gerenciamento de domínios. A receita separada de assinaturas não é calculada quando não há dados apropriados na estrutura financeira existente; nenhum indicador é inventado.

A administração não cria uma sessão falsa de gestor nem faz login silencioso como outra empresa. A configuração administrativa possui endpoints próprios; o painel de operação utiliza a sessão legítima do gestor da empresa.

### Catálogo e editor

Publicação explícita individual e em lote, categorias, nome online opcional, descrição, galeria, sincronização do preço ERP ou substituição online, preço promocional com período, destaque, busca, ordenação e paginação. Serviços são apresentados como serviços, sem compra como mercadoria; planos não são publicados como produto.

O editor permite logo, favicon, imagens principal desktop/mobile, cores de fundo/cabeçalho/rodapé/botões, tipografias predefinidas, estilos de cards/botões, banners ativos com imagens por viewport, textos/destinos controlados, programação, reordenação e remoção. Permite habilitar/reordenar seções, personalizar títulos/descrições, selecionar categorias em destaque e exibir promoções.

Informações comerciais incluem WhatsApp, telefone, e-mail, endereço, horários, Instagram, Facebook, políticas, privacidade e termos de compra. Rascunhos não alteram a aparência pública até publicar. Há prévia assinada temporária, recuperação de versões e restauração do padrão no rascunho. O gestor não pode inserir HTML, CSS ou scripts arbitrários.

A publicação de itens é imediata e independente do rascunho visual. Desativação, preço e saldo do cadastro ERP são consultados pelo catálogo; não há cópia de estoque mantida em memória.

### Imagens e Cloudflare R2

Reutilização automática da foto atual do ERP por endpoint público condicionado à publicação daquele produto e à empresa da loja. Não é necessário duplicar as fotos existentes no R2; uma galeria específica pode substituí-las. O gestor pode optar por não usar a foto do ERP.

Novos banners, categorias, logos e galerias usam o serviço de mídia existente com referência por empresa, validação de formato/conteúdo, limites de tamanho, otimização e deduplicação. Não há dependência do disco temporário do Render para preservar uploads.

Remover uma imagem do editor remove seu vínculo na configuração; não apaga automaticamente objetos que podem ser compartilhados por outras configurações. Não foi criada rotina destrutiva de limpeza do bucket.

Foram produzidas cinco imagens originais para a demonstração: golden retriever em ambiente doméstico e composições de alimentação, brinquedo, cama e higiene. Distribuídas em WebP, sem copiar marcas ou fotografias da referência visual. A referência orientou composição e hierarquia, não a identidade comercial da loja.

### Carrinho, pedido, estoque e financeiro

Carrinho separado por slug, quantidades UN inteiras e KG com três casas decimais, vírgula/ponto, cotação autoritativa no servidor, cupons, entrega/retirada e checkout como visitante ou consumidor autenticado.

O fluxo é:

1. O servidor recalcula preços, quantidades, descontos, disponibilidade e frete.
2. Uma cotação alterada exige revisão; valores enviados pelo cliente não prevalecem.
3. A persistência é idempotente e cria reserva com validade de 30 minutos, sem baixa física.
4. A confirmação do gestor baixa o estoque uma vez e gera Venda/ContaReceber na mesma transação, usando as estruturas existentes.
5. O recebimento manual parcial/integral atualiza venda, recebível e pedido de forma coordenada.
6. O cancelamento libera reserva ou recompõe o estoque já baixado. Se houve recebimento, exige estorno explícito e registra contrapartida financeira, preservando os pagamentos originais.
7. A conclusão depende de pagamento e entrega/retirada concluídos.

A disponibilidade online desconta reservas ativas. O serviço também protege movimentações ERP para não consumir esse saldo reservado. Não há cron novo para expiração: a validade é considerada nas consultas e transições. O pedido persistido fornece o identificador antes de abrir a mensagem opcional para o WhatsApp.

Não há gateway, cobrança de cartão, confirmação bancária automática nem emissão fiscal automática. Um registro de pagamento ou estorno manual não move dinheiro. As vendas conservam os campos fiscais existentes para o fluxo fiscal habitual, sem dispará-lo automaticamente.

### Consumidor, entrega, serviços e notificações

Contas de consumidores por loja, bcrypt, sessões em cookies HttpOnly, favoritos, endereços, histórico e repetição de pedido com nova revisão de cotação. Recuperação de senha reutiliza o provedor de e-mail já existente. Nenhuma vinculação de tutor é feita apenas por nome ou telefone.

Retirada, entrega própria, taxa fixa, gratuidade a partir de valor e faixas de CEP. Horários e prazo são informações configuradas pela empresa; o gestor confirma a execução. Não existe cálculo de rota de entregadores ou promessa logística externa.

Serviços remetem ao portal PetHub Cliente ativo da mesma empresa ou ao WhatsApp comercial. O e-commerce não duplica regras ou agenda. O pedido de horário continua sendo aprovado/recusado/reagendado no módulo existente.

Avisos de pedido pendente são derivados dos pedidos salvos, com card persistente enquanto houver pendência, acesso aos detalhes, confirmação, som opcional e reaproveitamento de push. A consulta periódica é feita no navegador, não por um segundo processo de automação no backend.

### Domínios, SEO e planos

Domínios únicos, prova TXT, consulta de IP público, certificado HTTPS e resposta da própria aplicação. A validação evita endereços privados e redirecionamentos que poderiam atingir serviços internos. É necessário cadastrar o domínio manualmente no mesmo serviço Render. A troca do principal é transacional; a desvinculação exige uma nova prova para reativar. Os vínculos revogados são preservados para não deixar aquele host cair nas rotas privadas do ERP.

Domínio principal verificado determina URL canônica, sitemap e redirecionamento dos alternativos. HTML público é renderizado no servidor, com title, description, Open Graph, favicon e dados estruturados de produto. Prévia/demo não são indexáveis. Painéis e APIs ficam fora da indexação pública nos hosts das lojas.

Empresas somente E-commerce são bloqueadas no backend ao tentar módulos ERP, conservando os acessos complementares explicitamente previstos. Sessões e contrato de empresas ERP sem loja continuam utilizando o fluxo existente.

## Banco de dados e migração

| Tabela nova | Conteúdo |
| --- | --- |
| `ecom_loja` | Empresa, slug, modelo, contrato, estado, rascunho/publicado, versão e flag demo. |
| `ecom_categoria` | Categorias comerciais da loja. |
| `ecom_publicacao` | Produto ERP, canal, atributos online, galeria, opção de foto ERP, promoção e destaque. |
| `ecom_pedido` | Pedido, chave de idempotência, itens e totais históricos, estados, cliente e documentos ERP associados. |
| `ecom_reserva` | Quantidades reservadas, produto/empresa, validade e estado. |
| `ecom_cupom` | Código único por empresa e regras de utilização. |
| `ecom_conta` | Conta de consumidor por loja. |
| `ecom_sessao` | Hash de sessão e expiração. |
| `ecom_token` | Hash de token de recuperação e validade. |
| `ecom_dominio` | Vínculo, desafio, verificação, HTTPS, principal e revogação. |
| `ecom_evento` | Auditoria administrativa/comercial. |
| `ecom_revisao` | Configurações publicadas recuperáveis. |

Precisão: valores monetários em DECIMAL(14,2) e reservas em DECIMAL(15,3). Índices cobrem tenant, slug/host únicos, publicações, pedidos, idempotência e reservas. As referências a tabelas ERP são validadas pela aplicação com escopo de empresa; a migração não adiciona chaves estrangeiras nem altera tabelas ERP existentes.

`preparar-ecommerce.js` autentica, verifica requisitos e executa criação aditiva das tabelas próprias, sem `alter:true` nem `force:true`. Se a base existente não tiver os campos/precisão exigidos, falha com diagnóstico antes de habilitar vendas. Não há exclusão de dados ou conversão implícita de estoque.

O serviço de mídia existente mantém sua própria tabela `midias_arquivos`, reaproveitada sem novo model duplicado. Quando há venda real confirmada, os documentos nas tabelas existentes são criados pelo fluxo normal e sob transação.

## Alterações pontuais nos arquivos existentes

- `backend/app.js`: instala o módulo no mesmo Express, injeta o carregador nos HTML servidos pelo backend e protege explicitamente as rotas auxiliares necessárias com autenticação existente. Não coloca autenticação global em `/api`.
- `backend/middleware/authUser.js`: após a validação original bem-sucedida, aplica o escopo do contrato somente E-commerce. Não troca JWT, sessão, credencial ou lógica de autenticação original.
- `backend/routes/itemRoutes.js`: atualização sob a transação compartilhada para coordenar reservas; correção do escopo de empresa em atualização de permissão de estoque negativo identificada na auditoria.
- `backend/routes/contaReceberRoutes.js`: intercepta apenas recebíveis originados de pedido online para manter coerência com pedido/venda; demais recebíveis seguem o fluxo existente.
- `backend/services/pushNotificationService.js`: acrescenta somente o payload do evento de novo pedido.
- `frontend/item/novo-produto.html`, `editar-produto.html`, `novo-produto.js`, `editar-produto.js`: integração opcional de publicação após salvar o cadastro, com atualização do cache dos scripts.

O arquivo `backend/services/whatsappService.js` permanece idêntico ao início do trabalho, SHA-256 `d7b1d7ed853c6dc59bbc32357f97bee58e6e97802e96477b4e07a9b424713576`. Não foram modificados conexão, autenticação, sessão, reconexão, biblioteca, filas ou lembretes. Os arquivos originais `dashboard.html` e `dashboard.css` também permaneceram inalterados. O painel novo reaproveita sua estrutura visual.

## Segurança

Autenticação Admin/gestor separadas, checagem de permissão e contrato no servidor, consultas com empresa, DTO público sem custo/margem, validação dos vínculos de mídia/produto/categoria, valores calculados no servidor, idempotência e locks de produto/pedido.

Cookies de consumidor HttpOnly/SameSite Strict e Secure em HTTPS, tokens armazenados por hash, validação de origem em mutações, CSP, saída escapada, restrições de conteúdo/mídia, limites de tentativas e de trabalho bcrypt. Rate limiting é local ao módulo/processo e utiliza identificação do proxy configurado sem mudar `trust proxy` global do ERP.

A loja não recebe autorização para ler APIs privadas pelo domínio próprio. Hosts conhecidos pendentes ou revogados também não caem no ERP. Credenciais e variáveis de ambiente não estão no pacote.

## Testes executados e evidências

**199 testes passaram; zero falhas, zero testes ignorados**, na execução consolidada final. São 32 testes do novo módulo e 167 testes existentes. O ajuste final de CSS em tela de 320 px foi seguido da reexecução dos cinco testes de interface, todos aprovados, e conferência no navegador.

Verificação de sintaxe: 36 arquivos JS/CJS do pacote, incluindo artefatos compactados, sem falhas. `TESTES-AUTOMATIZADOS.txt` preserva a saída da execução consolidada.

| Grupo | Verificações locais aprovadas |
| --- | --- |
| Pedidos/estoque | KG, centavos, reserva, confirmação repetida, cancelamento, estorno, UN fracionada recusada, produto inativo, exclusão protegida, rollback após falha. |
| Financeiro | Venda e recebível, recebimento parcial/integral, estorno com contrapartida, conclusão, bloqueio de alteração direta incoerente e preservação de atualização fiscal. |
| Segurança | Empresa incorreta, token ausente, permissões, contrato somente loja, origem indevida, DTO sem custo, XSS escapado e validação de configuração. |
| Publicação | Rascunho, publicação explícita, preço ERP dinâmico, cotação desatualizada, modelo exclusivo do Admin, prévia assinada e navegação preservada. |
| Cupons | Valor mínimo, elegibilidade, limite, primeira compra, expiração, desconto e saldo de reserva expirada. |
| Domínios | Validação de host/IP, prova TXT/TLS por adaptadores controlados, host privado bloqueado, principal único e nova prova após revogação. |
| Consumidor | Sessão por loja, perfil, favoritos, recuperação de acesso com adaptador de envio controlado e revogação. |
| Mídia | Uso do serviço existente, referência persistida, leitura após recriar o serviço, recusa de mídia de outra empresa e acesso público à foto ERP só quando publicada. |
| Interface | Calculadora compartilhada/minificada, vírgula/KG, subtotal, institucional sem carrinho, IDs únicos no shell, cores, favicon, versões mobile e banners. |
| Regressão existente | Login, códigos comerciais, granel, importação, listagens multiempresa, portal do cliente, contas a pagar, orçamentos/estoque, PDF/comprovantes/logo, Taxi Dog e fronteira IA/WhatsApp. |

Os testes de integração usam Express/HTTP reais locais e models Sequelize sobre SQLite em memória, com dados descartáveis. As transações da fixture são serializadas por limitação do adaptador SQLite; os testes concorrentes verificam comportamento lógico/idempotência, **não provam a concorrência física do TiDB**. Autenticação por cabeçalhos e adaptadores de envio existem somente nas fixtures, não no código de produção.

### Navegador e responsividade

Verificados os dois modelos, carrinho KG e cotação, salvamento do editor e prévia móvel assinada. Em um teste isolado no Chrome, ambos os modelos foram carregados em iframes reais de 320, 390, 768, 1280 e 1920 px. Larguras internas disponíveis: 305, 375, 753, 1265 e 1905 px devido à barra vertical; `scrollWidth` igual a `clientWidth` em todos os dez cenários finais. Foi corrigido um excesso de 4 px no texto “Minha conta” do institucional a 320 px. A navegação do menu usa rolagem interna intencional em telas estreitas.

Esses resultados verificam o layout renderizado das páginas de demonstração; não equivalem a teste em todos os aparelhos/navegadores ou catálogo real de cada empresa. As ferramentas locais de QA e seus acessos fictícios não estão na entrega.

### Desempenho local

| Ensaio final | Tempo observado | Consultas por página |
| --- | --- | --- |
| Catálogo com 10 itens adicionais à fixture | 2,44 ms | 3 |
| Catálogo com 250 itens adicionais | 2,95 ms | 3 |
| Catálogo com 1.000 itens adicionais | 4,31 ms | 3 |
| 20 leituras simultâneas do catálogo de 1.000 itens | 55,88 ms no total | Páginas limitadas a 24 itens |

São tempos de uma execução em SQLite local; não são latência Render, TiDB ou de rede móvel, nem previsão de capacidade de produção. Catálogo público limitado a 48 itens por página; seleção de produto do gestor e listagem do Admin são paginadas. Reservas são somadas por lote, evitando uma consulta por item do catálogo.

JS/CSS são entregues minificados, sem novo build obrigatório no servidor, com redução aproximada de 39% dos bytes dos fontes. Assets estáticos têm cache de uma hora; imagens usam WebP, lazy loading e versões específicas. A disponibilidade/preço de checkout não é atendida por cache desatualizado. Informações de domínio possuem cache curto com invalidação no gerenciamento.

Core Web Vitals (LCP, INP, CLS), carga sustentada, uso de CPU/RAM do serviço real e efeitos sobre a latência das automações **não foram medidos em produção**. Precisam ser acompanhados em homologação/canário. Não há promessa de metas atingidas sem medição.

## Validações que ainda dependem do ambiente real

- Execução da migração e inspeção do schema/DDL no TiDB configurado no Render.
- Locks, contenção, deadlocks e concorrência física entre pedidos, caixa e entradas/saídas no TiDB.
- Upload/leitura/restart com as credenciais e o bucket Cloudflare R2 reais. O reaproveitamento foi testado localmente com o serviço de mídia e adaptador de armazenamento, não com suas credenciais.
- Entrega de e-mail e push em aparelhos reais; nenhum e-mail/WhatsApp foi enviado a clientes.
- DNS, certificado e domínio próprio no Render; os testes automatizados usam adaptadores e HTTP local, não um domínio do cliente.
- Emissão fiscal habitual sobre uma venda online, quando utilizada, e reconciliação financeira com os cadastros reais.
- Experiência em Safari/iOS/Android e testes de acessibilidade ampliados.

## Limites operacionais e decisões explícitas

- Não há marketplace, processador de pagamento, emissão automática de notas, cobrança automática de assinatura ou contratação de domínio.
- Agendamento utiliza o portal existente; não foi incorporada uma segunda agenda dentro do site.
- Não existe impersonação de gestor pelo Admin. A operação do painel precisa da sessão da própria empresa.
- Indicadores de faturamento usam pedidos pagos e excluem demonstração. Ranking e evolução consideram até os últimos 5.000 pagamentos do período; o limite é informado na resposta/interface. Período máximo de relatório: 93 dias. Totais principais são agregados no banco.
- Limites de requisição são por processo. Uma futura expansão para múltiplas instâncias requer coordenação distribuída e revisão do ambiente de sessão/WhatsApp atual; não foi adicionado Redis ou outra infraestrutura.
- Se a migração ainda não foi aplicada, o canal responde com diagnóstico de indisponibilidade. Isso não deve ser tratado no frontend como catálogo vazio.
- O carregador do ERP/Admin é injetado pelo Express. Hospedagem estática externa antiga precisa servir os caminhos novos pela aplicação atualizada; veja o guia de instalação.
- Os arquivos completos partem da cópia desta conversa. Não foi possível comparar um commit atual de produção nem validar modificações feitas fora desta cópia.

## Dependências, infraestrutura e custos

Nenhum arquivo de dependências de produção foi substituído. O módulo utiliza Express, Sequelize, bcryptjs, multer e serviços existentes. `sharp` e `@aws-sdk/client-s3` já são requisitos do armazenamento R2 do PetHub e precisam permanecer no seu pacote publicado. O compilador esbuild foi usado somente para produzir os assets desta entrega; não é dependência de execução nem precisa ser instalado no Render. Os testes de DOM requerem jsdom em ambiente de desenvolvimento e Node compatível com o adaptador SQLite dos testes.

Nenhum serviço pago foi contratado. O aumento de imagens, tráfego e consultas consome as cotas existentes de R2, Render e TiDB. Domínios adicionais podem ter cobrança conforme o plano Render vigente; não presuma custo ilimitado zero. A configuração DNS/Render permanece manual e o domínio pode continuar registrado no nome do cliente.

## Deploy, ativação e rollback

O roteiro completo está em `LEIA-PRIMEIRO.md`: mesclar arquivos, preservar dependências/segredos, configurar `ECOMMERCE_BASE_URL` e `ECOMMERCE_SECRET`, executar migração na homologação, acrescentá-la ao Pre-Deploy existente, revisar e só então publicar com sua autorização. Não há aplicador Windows.

Ative primeiro uma única empresa de homologação, teste UN/KG, pedido/cancelamento/recebimento e isolamento; acompanhe logs e consumo do mesmo serviço. Expanda somente depois de confirmar as operações e automações habituais.

Rollback preferencial: suspender comercialmente as lojas, mantendo o módulo e suas proteções. Isso preserva histórico, contratos, reservas e integrações de pedidos já confirmados. Se for indispensável retirar código:

1. Suspenda novas operações do canal.
2. Resolva ou cancele, pelo fluxo correto, pedidos confirmados que já baixaram estoque. Reconcilie venda, recebível e eventual pagamento/estorno.
3. Preserve as tabelas e cópia dos dados; não use DROP, force-sync ou restauração de banco por cima de operações novas.
4. Preserve a restrição dos contratos somente E-commerce, ou revogue esses acessos antes de voltar para uma versão que não compreende esse contrato.
5. Revise os nove arquivos alterados contra a cópia anterior e retire somente a integração deste módulo. Não reverta indiscriminadamente alterações posteriores do seu sistema.
6. Verifique login, caixa, estoque, agenda, financeiro, portal e WhatsApp após a reversão.

## Referências técnicas consultadas

- [Render — Custom Domains](https://render.com/docs/custom-domains)
- [Express — Behind Proxies](https://expressjs.com/en/guide/behind-proxies.html)
- [TiDB — Pessimistic Transactions](https://docs.pingcap.com/tidb/stable/pessimistic-transaction/)

As referências descrevem comportamento e configuração dos provedores; não são evidência de um deploy ou teste realizado no seu ambiente.
