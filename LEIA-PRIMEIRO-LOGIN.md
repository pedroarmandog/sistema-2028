# PetHub — Correção de login e estabilidade de sessão

O ZIP contém arquivos completos. Copie para o projeto, sem aplicador de Windows.

## Publicação

1. Faça backup dos arquivos do projeto. Esta entrega complementa a versão de Segurança Multiempresa e a correção de Meus Itens desta conversa; não restaure arquivos antigos por cima dela depois.
2. Extraia o ZIP. Copie e mescle `backend`, `frontend` e `tests` nas pastas equivalentes da pasta principal do projeto, onde está o `package.json`. Substitua os arquivos presentes no pacote, sem apagar diretórios.
3. No Render, confira as variáveis de cookie conforme a tabela abaixo. Preserve os valores atuais de `JWT_USER_SECRET` e `JWT_SECRET`; não gere outros segredos para aplicar este pacote.
4. Envie os arquivos ao GitHub e faça o deploy no Render. Esta correção não exige nova migração de banco nem novas dependências de produção. Preserve os comandos de build e pre-deploy já utilizados nas entregas anteriores.
5. Reabra o sistema e faça login. Atualize as abas antigas para receber o JavaScript novo. No App do Gestor, feche e reabra o aplicativo para ativar o service worker atualizado.

O banco, os arquivos de sessão do WhatsApp e as dependências do projeto não foram substituídos. Nenhuma alteração foi aplicada ao servidor/banco de produção neste trabalho.

## Cookies no Render

| Variável | Configuração |
|---|---|
| `COOKIE_DOMAIN` | Para acesso pelo domínio `pethub-api-wdna.onrender.com`, deixe ausente. Se estiver como `.onrender.com`, remova. Não preencha com `null`, `undefined` ou o texto `vazio`. O padrão novo é cookie restrito ao próprio host. |
| `COOKIE_SAMESITE` | No ERP servido pelo próprio Render, use `Lax` ou deixe ausente. `None` é destinado a acesso cross-site e exige HTTPS/Secure. |
| `COOKIE_SECURE` | Em HTTPS o código ativa Secure; localhost HTTP continua funcionando. Pode manter `1` no Render. |
| `JWT_USER_SECRET` / `JWT_SECRET` | Preserve os segredos existentes. Ausência é configuração indisponível (503), não motivo para usar chaves fixas. |
| `ECOMMERCE_BASE_URL` | Preserve a URL canônica HTTPS da plataforma. Hosts próprios conhecidos do PetHub/Render e o hostname do serviço não dependem da descoberta de domínio de loja para servir login. |

Se você usa um domínio próprio e configurou intencionalmente `COOKIE_DOMAIN`, ele deve ser um domínio seu e corresponder ao host da API. Não use sufixos públicos como `.onrender.com`, `.pages.dev` ou `.com.br`. CORS/HTTPS e políticas de cookies de terceiros precisam ser conferidos se frontend e API estiverem em sites diferentes; não desative as proteções do navegador para contornar isso. A configuração padrão validada aqui é same-origin no Render, e o mobile também utiliza Bearer.

## Comportamentos esperados

- Uma falha temporária de banco/validação retorna 503 com indicação de nova tentativa e não invalida o token.
- 429/5xx/timeout não limpam credenciais no desktop/mobile.
- Token inválido, expirado, vínculo removido, usuário desativado ou sessão revogada continuam bloqueados.
- O logout encerra somente o token usado nessa chamada, mesmo que o body informe outro dispositivo.
- Sessões de navegadores diferentes deixam de ser mescladas pelo IP. O limite contratado da empresa continua sendo respeitado e pode encerrar sessões antigas quando excedido.
- Sessões já marcadas como encerradas por versões anteriores não são reativadas automaticamente. Esses usuários precisam fazer login novamente.
- Contas e dados de empresas distintas continuam isolados; não foi reintroduzida autenticação por cookie de ID sem assinatura.

Para testar duas empresas simultaneamente no desktop, use sessões de navegador independentes (por exemplo, perfis diferentes ou navegador normal e anônimo). Cookies são compartilhados por abas de um mesmo perfil; não trate duas abas comuns como dois ambientes de cookie independentes.

## Verificação após deploy

Confira login, recarga, abertura de dados, logout de uma sessão sem encerrar a outra e uso do App do Gestor. Em instabilidade de API o mobile deve tentar reconectar automaticamente, inclusive sem ocorrer o evento de rede `online`. O bloqueio administrativo e a expiração legítima devem continuar funcionando.

Leia o relatório para cobertura dos testes, limitações de produção e compatibilidade dos tokens legados. Os testes de laboratório não substituem essa conferência após publicar.
