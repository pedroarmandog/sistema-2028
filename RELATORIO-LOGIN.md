# PetHub — Relatório de correção de autenticação e carregamento

Data: 29/11/2026. Correção implementada na cópia do código disponível nesta conversa. Produção não foi modificada.

## Causas identificadas e reproduzidas

Não havia apenas uma falha. Foram identificadas causas independentes no fluxo de autenticação, compatíveis com login seguido de desconexão, dados ausentes e reconexão infinita.

1. **Domínio inválido do cookie.** Sem `COOKIE_DOMAIN` explícito, o login derivava os dois últimos segmentos do host. No Render isso produz `.onrender.com`, que é um sufixo público e é rejeitado pelo navegador. Em hosts brasileiros o mesmo algoritmo pode produzir `.com.br`, também inválido. O login respondia 200 e retornava o JWT, mas o desktop dependia do cookie HttpOnly nas chamadas seguintes. A retirada do fallback inseguro de ID de usuário, feita no isolamento multiempresa, expunha essa falha preexistente: o cookie de ID legado não substitui um JWT válido. A rejeição do domínio antigo e a aceitação do cookie host-only foram reproduzidas com CookieJar/PSL; o novo login foi testado por HTTP com Host do Render e TLS informado pelo proxy.
2. **Erro operacional convertido em credencial inválida.** O `try/catch` do middleware envolvia a verificação JWT e consultas ao usuário, empresa e sessão. Falhas de banco podiam terminar como 401 ou como ausência de autenticação. Os clientes podiam interpretar essas respostas como motivo de logout. Agora falhas operacionais retornam 503; apenas falhas comprovadas de credencial/sessão retornam 401. Não se concede acesso quando a validação necessária não pode ser concluída.
3. **Sessões mescladas/encerradas indevidamente.** O registro reaproveitava sessões pelo IP ou usuário e encerrava todas as demais sessões do mesmo usuário, independentemente do limite contratado. O logout podia usar `device_id` ou um `jwt.decode` não verificado para encerrar várias sessões. Agora há token único por login, registro por hash e limite contratual em transação; logout verifica assinatura e revoga somente o token apresentado.
4. **JWTs idênticos em logins no mesmo segundo.** Sem `jti`, dois logins com os mesmos claims/iat podiam gerar o mesmo token e compartilhar o identificador de sessão. Cada novo login recebe identificador aleatório.
5. **Validação incompleta em cache.** O retorno antecipado do cache de usuário pulava verificações de revogação/bloqueio. Agora a consulta de sessão não é pulada pelo cache de vínculo. Apenas operações simultâneas de validação são compartilhadas; falhas não são cacheadas como sucesso. O cache de vínculo continua curto e isolado por usuário/empresa.
6. **Compatibilidade do campo empresas.** Algumas etapas do login descartavam strings JSON e apenas aceitavam arrays. A normalização de membros agora é comum ao login/middleware e aceita os formatos legados válidos sem confiar em empresa enviada no body/query.
7. **Mobile interpretando indisponibilidade como ausência de login.** A verificação retornava `null` para 429/5xx, levando o boot à tela de login. Além disso, a reconexão aguardava apenas `online`: uma API que voltasse do 503, sem mudança de conectividade do aparelho, não provocava nova verificação. Agora essas situações preservam o token e há tentativas com intervalo crescente, sem sobreposição.
8. **Interferência do canal E-commerce antes do ERP.** A descoberta de domínio da loja consultava o banco antes de encaminhar também requisições do host principal. Hosts da plataforma passam diretamente, mantendo a proteção dos domínios personalizados. Verificações de identidade/sessão não dependem da disponibilidade do canal comercial. As restrições dos contratos somente E-commerce continuam nos endpoints do ERP.
9. **Fila/timeout de requisições.** Um erro síncrono no fetch original podia deixar o limitador com uma posição ocupada. Requisições em espera não eram removidas ao cancelar. A fila passa a liberar a posição, respeitar cancelamento e ter timeout para APIs comuns; SSE/eventos não recebem esse timeout genérico. Os clientes JSON também mantêm timeout durante leitura da resposta e não consideram HTML inesperado como sessão inválida.
10. **Bloqueio herdado por nome.** Uma busca de fallback por nome podia aplicar bloqueio de empresa homônima. O vínculo comercial é verificado pelo CNPJ normalizado, com fallback somente para o estado da própria empresa.

Essas causas foram confirmadas no código e/ou reproduzidas nos testes. Não houve leitura das variáveis atuais do Render nem de seu banco/logs autenticados nesta tarefa, portanto não se afirma que cada ocorrência de produção tenha tido exatamente a mesma combinação de causas.

## Arquivos e mudanças

| Área | Arquivos principais | Mudança |
|---|---|---|
| Cookie | `backend/services/autenticacao/cookie.js`, `usuarioController.js` | Host-only, Secure em HTTPS, validação da configuração explícita, mesmas opções no logout |
| JWT/autorização | `backend/middleware/authUser.js` | Separação de erro de token e erro de serviço; membro/empresa/bloqueio/sessão validados; jti; códigos de erro explícitos |
| Sessões ERP | `backend/controllers/acessosController.js` | Registro por token, limite contratual com lock/transação, sem mesclar pelo IP ou forçar uma sessão por usuário |
| Estado/logout | `backend/routes/usuarioRoutes.js` | Credencial Bearer tem precedência ao cookie; heartbeat/estado com validação real; logout não confia em body/device_id/decode sem assinatura |
| E-commerce | `backend/ecommerce/index.js` | Host ERP e verificação de identidade separados da descoberta de domínio; contrato somente loja continua protegido |
| Desktop | `frontend/api/api-client.js`, `frontend/dashboard.js`, `frontend/components/fetch-ratelimiter.js` | Sem logout em falha temporária, status de erro preservado, timeout/cancelamento e fila recuperável; sem repetir busca falha retirando filtros |
| Mobile | `frontend/mobile/services/api.js`, `auth.js`, `app.js`, `service-worker.js` | Credenciais preservadas em indisponibilidade, reconexão programada, logout correto, descarte de resposta se o token mudar e atualização do cache estático |
| Testes | `tests/autenticacao/*`, fixtures multiempresa | HTTP/JWT/cookie e frontend com falhas controladas; fixtures com sessões reais |

A lista integral e hashes estão em `ARQUIVOS.md` e `MANIFESTO.json`. Dois helpers de contexto multiempresa são reentregues sem alteração como dependências. Nenhum HTML/CSS, biblioteca/serviço/fila de WhatsApp, configuração de TiDB/R2 ou arquivo de dependências foi alterado.

## Tratamento de status

| Situação | Resposta/comportamento |
|---|---|
| Credencial ausente, falsa, expirada ou vínculo inválido | 401 com identificação de sessão inválida; acesso recusado |
| Sessão revogada/inativa | 401 nos recursos; estado/heartbeat informa inativa para compatibilidade com os clientes |
| Empresa bloqueada | 403 e flag de bloqueio preservados; não contorna o contrato |
| Banco/validação indisponível | 503, Retry-After e `sessionInvalid:false`; sem limpar cookie/token e sem autorizar dados sem validação |
| Limite de requisições | 429 permanece; clientes não interpretam como logout |
| 500/502, erro de rede, timeout ou resposta incompleta | Falha operacional na interface; token preservado e erro disponibilizado para tratamento |
| Recuperação da API no mobile | Nova verificação programada, mesmo sem evento online |

Uma falha de módulo/consulta principal não é convertida em resposta fictícia vazia. Dados continuam sendo carregados da API com empresa autenticada. Uma função pode exibir erro local enquanto outras requisições válidas continuam funcionando.

## Testes e evidências

**326 testes aprovados, zero falhas**, incluindo 27 testes novos de autenticação/cookies/frontend. O log completo é `TESTES-REGRESSAO.log`. A checagem sintática dos arquivos alterados consta em `SINTAXE.json`.

Os testes novos verificam:

- Rejeição do cookie com Domain `.onrender.com` e aceitação host-only, sem envio para outro subdomínio.
- Login HTTP com Host do Render, cookie Secure/HttpOnly, JWT correto e recarga via cookie.
- Três empresas e usuários diferentes, com JWTs independentes, leitura de clientes/pets/itens/movimentos e identificação própria.
- Logout da sessão A sem encerrar B/C; assinatura falsa e device_id de terceiro não revogam sessões de terceiros.
- Precedência do Bearer quando o cookie pertence a outra sessão; logout do Bearer não limpa o cookie diferente.
- 503 em falha de banco durante validação, recuperação com o mesmo JWT e ausência de Set-Cookie apagando a sessão.
- Revogação detectada mesmo com vínculo de usuário em cache; token expirado, assinatura falsa e empresa adulterada bloqueados.
- Token único por login no mesmo segundo; ausência de registro em token novo rastreado não é tratada como sessão legada.
- Múltiplas sessões do mesmo usuário/IP dentro do limite; acima do limite, somente antigas elegíveis são encerradas.
- Falha ao registrar novo login mantém as sessões anteriores funcionando e não entrega cookie de sucesso.
- Empresas legadas em JSON e rejeição de senha incorreta sem apagar sessão existente.
- Requisições concorrentes compartilham validação de vínculo, sem misturar empresas.
- Token de longa duração com emissão simulada há três semanas e validade restante continua válido; expiração legítima continua recusada.
- 429/500/502/503 e timeout no mobile preservam token; após recuperação, a identidade é validada novamente.
- HTML inesperado da API não vira logout; reconexão agenda nova consulta sem depender de online.
- Desktop mantém sessão em 429/5xx/rede e não duplica a busca removendo filtros.
- Limitador recupera uma falha síncrona e respeita cancelamento de requisição.
- API/canal E-commerce indisponível não intercepta login/identificação do host ERP; testes anteriores continuam validando domínio de loja e contrato somente E-commerce.

A regressão abrange os testes anteriores de Meus Itens, isolamento, E-commerce, estoque/busca, códigos, granel, login público, Taxi Dog, contas a pagar, importação, portal, IA, comprovantes, orçamentos e PDFs. Asserções de segurança não foram removidas para obter aprovação; uma fixture antiga recebeu um cadastro real de EmpresaPainel, necessário ao novo registro transacional de sessões.

## Ambiente de teste e limites

Os cenários usam HTTP local, JWTs reais, models/controllers reais e SQLite em memória. CookieJar/PSL e JSDOM/VM verificam o comportamento de cookies e clientes; não houve sessão real em navegador/dispositivo de produção. Serviços externos são adaptadores de teste sem envio de mensagens. O cenário de longa permanência usa timestamps, não monitoramento real durante semanas.

Não houve teste de carga distribuída, migração no TiDB, monitoramento prolongado no Render, teste físico de PWA/iOS, inspeção da política de cookies do navegador do usuário nem uso de empresas ativas em testes invasivos. O lock/transação utiliza a arquitetura Sequelize existente e precisa ser conferido no ambiente publicado com os limites contratados reais. Uma confirmação final operacional após o deploy continua necessária; não se declara produção validada remotamente.

CORS e variáveis foram inspecionados no código; as variáveis efetivas do serviço não foram acessadas. As origens autorizadas não foram ampliadas. Em hospedagem cross-site, SameSite=None/Secure, CORS e bloqueio de cookies de terceiros precisam ser coerentes; não se promete que alterar o cookie torne toda configuração cross-site equivalente a same-origin.

## Compatibilidade e impactos

- Não há nova tabela, coluna ou migração nesta entrega. A estrutura de usuários/empresas/sessoes_ativas das versões anteriores é reutilizada. Nenhum registro existente é excluído ou reativado em massa.
- Tokens existentes continuam aceitos se assinatura, validade, vínculo, empresa e eventual registro estiverem válidos. Registros já revogados continuam revogados. JWT_USER_SECRET/JWT_SECRET não devem ser trocados para instalar o pacote.
- Por compatibilidade, tokens legados sem registro continuam exigindo assinatura, validade e vínculo de banco. Versões anteriores que perderam registros de sessão não permitem reconstruir retroativamente seu histórico. Novos tokens marcados como rastreados exigem o registro. Contas sem correspondente EmpresaPainel mantêm o fluxo legado; revise o cadastro/CNPJ no Admin para aplicar rastreamento e limite contratuais completos.
- O vínculo de usuário/empresa e o bloqueio têm cache curto; isso não é promessa de revogação de vínculo instantânea em múltiplas instâncias. Sessão rastreada revogada é consultada por hash e não é pulada pelo cache do usuário.
- Múltiplos logins dentro do limite passam a coexistir corretamente. Quando o limite da empresa for excedido, uma sessão antiga pode ser encerrada intencionalmente; expiração, logout e ação administrativa também continuam válidos.
- Em falha do banco, não há acesso por “confiar no token” sem concluir as verificações necessárias. A resposta é temporária e recusada, preservando a credencial para a próxima tentativa.
- Timeouts de API limitam a espera; uma escrita que já tenha sido processada no servidor não é desfeita por cancelamento do cliente. Não há repetição automática de gravações. Antes de reenviar uma operação incerta, confira seu resultado no sistema.
- O service worker mudou de versão para atualizar assets. O cache de dados privados continua fora do armazenamento offline compartilhado.

## Publicação

Copie os arquivos completos e publique no Render seguindo `LEIA-PRIMEIRO-LOGIN.md`. Preserve build/pre-deploy, dependências, segredos e sessões do WhatsApp. Não há aplicador Windows nem comando de migration adicional para esta entrega. Confira COOKIE_DOMAIN no Render: o domínio padrão da plataforma não deve ser colocado nesse campo. Após deploy, reabra o ERP/app, efetue login e valide a operação com suas contas autorizadas.
