# PetHub E-commerce v1 — instalação e ativação

Entrega em arquivos completos. Extraia o ZIP e **mescle** as pastas `backend`, `frontend` e `tests` com as pastas de mesmo nome na raiz de `sistema-2028` (onde está o `package.json`). Substitua somente os arquivos correspondentes. Não apague as pastas antigas. Não há aplicador para Windows.

O pacote contém dois modelos: **Loja com catálogo e carrinho** e **Institucional e serviços**. Somente o Admin escolhe o modelo de cada empresa.

## 1. Antes de publicar

- Faça uma cópia do projeto atual e um backup do banco.
- Preserve o `package.json`, o `package-lock.json`, o `.env` e as variáveis atuais do Render. Eles não estão no ZIP.
- A base desta entrega é a cópia do projeto disponível nesta conversa. Revise diferenças caso você tenha alterado recentemente os mesmos nove arquivos existentes; eles estão relacionados em `ARQUIVOS.md`.
- O armazenamento existente precisa continuar funcionando, com `@aws-sdk/client-s3` e `sharp` presentes nas dependências atuais. Como você confirmou que o R2 funciona em produção, não substitua suas dependências pela cópia antiga disponível nesta conversa.

## 2. Variáveis do mesmo serviço Render

Mantenha `DB_*`, `MEDIA_S3_*`, JWT, WhatsApp e todas as demais variáveis existentes.

Adicione:

| Variável | Configuração |
| --- | --- |
| `ECOMMERCE_BASE_URL` | URL HTTPS do mesmo serviço, por exemplo `https://pethub-api-wdna.onrender.com`, sem caminho de página. |
| `ECOMMERCE_SECRET` | Segredo aleatório com pelo menos 32 caracteres, estável entre deploys. Não reutilize nem altere segredos existentes. |
| `ECOMMERCE_PROXY_HOPS` | Opcional. `1` para acesso através do proxy do Render. No Render, esse valor já é o padrão do módulo. |

Para gerar um segredo **no seu computador**, use `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` e copie o resultado para o campo protegido do Render. Não coloque o resultado no Git.

**Cloudflare R2:** continue usando o bucket, endpoint e credenciais atuais `MEDIA_S3_BUCKET`, `MEDIA_S3_ENDPOINT`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY`, `MEDIA_S3_REGION`. Nenhum bucket novo é necessário. A aplicação serve as imagens através dos seus próprios caminhos; não é necessário tornar o bucket inteiro público.

Recuperação de senha das contas de consumidores reutiliza `COMMUNITY_RESEND_API_KEY` e `COMMUNITY_MAIL_FROM`, quando já configuradas. Sem elas, esse recurso informa indisponibilidade. Não há criação ou contratação automática de provedor.

## 3. Preparar o banco

Execute no ambiente de homologação com o banco correspondente configurado:

```sh
node backend/scripts/preparar-ecommerce.js
```

Esse comando faz verificações de estrutura e cria somente as 12 tabelas `ecom_*`. Não inicia o WhatsApp, não abre outro servidor, não publica lojas e não modifica saldos existentes.

Se informar que o estoque precisa ser `DECIMAL(15,3)`, pare a ativação do comércio e revise a migração **já existente** `backend/scripts/preparar-granel.js`. A preparação do e-commerce não converte nem arredonda seus saldos silenciosamente. Confira também eventuais campos fiscais/financeiros faltantes indicados pelo comando.

No Render, mantenha o Build Command e Start Command atuais. No **Pre-Deploy Command**, preserve os comandos existentes e acrescente ao final:

```sh
&& node backend/scripts/preparar-ecommerce.js
```

Não substitua as migrações existentes por esse trecho. O início continua sendo `npm start` → `node backend/app.js`.

A publicação deve ocorrer somente depois da sua revisão e validação em homologação. **Nenhum deploy ou comando no banco de produção foi executado nesta entrega.**

## 4. Ativar uma empresa

1. Abra o Admin Dashboard pela origem servida pelo backend atualizado.
2. Na nova coluna **E-commerce**, clique em **Ativar**.
3. Escolha contrato: Somente ERP, Somente E-commerce ou ERP + E-commerce.
4. Escolha o modelo: Loja com catálogo e carrinho ou Institucional e serviços.
5. Defina o slug exclusivo e deixe **Em configuração**. Salve o contrato.
6. Reabra **Gerenciar** para configurar identidade e conteúdo; o Admin também pode enviar o logo e gerenciar o domínio. O gestor dispõe do editor completo no painel.
7. Entre como gestor da própria empresa e abra **E-commerce** no menu, ou `/ecommerce/painel.html` na mesma origem.
8. Configure identidade, imagens, políticas, contato, entrega e pagamentos presenciais. Salve o rascunho.
9. Publique explicitamente os produtos/serviços desejados em **Produtos e serviços**, ou use a opção de publicação no cadastro do item. Criar a loja não publica a base inteira automaticamente.
10. Confira a **Prévia desktop/celular** e clique em **Publicar**. O endereço é `/loja/SEU-SLUG`.

As fotos do ERP são reutilizadas por padrão, sem novo upload. Fotos adicionais da publicação têm prioridade. É possível desligar “Usar a foto cadastrada no ERP” em cada publicação.

Os nomes, preços sem substituição online e estoque acompanham o ERP. Alterações de aparência ficam em rascunho até publicar. A publicação/ocultação individual do produto é uma ação imediata do catálogo.

Usuários com lista restrita de permissões precisam de `ecommerce.gerenciar` ou permissão de configuração compatível com o padrão existente. O contrato “Somente E-commerce” é verificado no backend; ocultar menus não é a única proteção.

## 5. Validar antes de liberar vendas reais

- Crie uma loja de homologação e publique um produto UN e um KG com saldo conhecido.
- Faça pedido de 0,250 kg a R$ 19,90/kg e confira **R$ 4,98**.
- Pedido recebido reserva o saldo por 30 minutos; não baixa o estoque físico nessa etapa.
- **Confirmar** baixa o estoque uma vez e cria venda/recebível. Confira os registros nos módulos existentes.
- Registre recebimento parcial e integral; confira o saldo financeiro.
- Cancele pedido não pago e confira a recomposição. Pedido já recebido exige **Estornar** com confirmação explícita.
- Recarregue as páginas e reinicie a homologação; confira pedidos e imagens persistidos.
- Faça o mesmo em outra empresa e confira o isolamento.
- Confira login, caixa, agenda, disparos e lembretes habituais. Os testes automatizados não substituem esse teste com a estrutura real do TiDB.

Recebimentos e estornos são **registros manuais**: não transferem dinheiro, não cobram cartão, não acionam gateway e não emitem nota fiscal automaticamente. Abrir o WhatsApp não confirma pagamento.

Serviços direcionam ao PetHub Cliente já configurado para a empresa ou ao contato comercial. A aprovação/recusa/proposta de horário permanece no fluxo existente; não foi criada outra agenda.

## 6. Domínio próprio, opcional

1. Vincule o domínio no painel e copie o TXT apresentado: nome `_pethub.seu-dominio` e valor completo `pethub=...`.
2. Cadastre o TXT no DNS do domínio.
3. No **mesmo Web Service do Render**, abra Settings → Custom Domains e adicione o domínio.
4. Configure no DNS os registros exatos indicados pelo Render. Aguarde verificação e certificado HTTPS.
5. Volte ao painel e clique em **Verificar**. O módulo valida TXT, HTTPS e a resposta da própria aplicação nesse domínio.
6. Defina o principal; os outros domínios verificados redirecionam para ele. Desvincular no painel revoga o acesso à loja por aquele vínculo; não remove registros DNS nem a configuração do Render automaticamente.

Não aponte a loja para uma hospedagem estática separada. Catálogo, pedidos e renderização pública são atendidos pelo mesmo Express. Um frontend antigo servido exclusivamente pelo Cloudflare Pages não recebe a injeção de scripts feita pelo backend: acesse o Admin e o painel pela origem do serviço atualizado ou publique esses caminhos através do mesmo serviço.

Nenhum domínio, plano adicional ou serviço foi contratado. Confira eventuais limites/custos de domínios adicionais no seu plano Render.

## 7. Demonstrações opcionais

Somente no banco em que deseja criar dados de demonstração, execute conscientemente:

```sh
node backend/scripts/criar-demo-ecommerce.js --confirmar-demo
```

O comando cria duas **novas empresas isoladas**, com produtos fictícios e imagens no armazenamento existente. Não cria usuários ERP nem associa dados de uma empresa real. URLs: `/loja/pethub-demonstracao` e `/loja/pethub-servicos-demo`. Pedidos demo não geram baixa física, venda ou recebível real. Não execute esse comando no Pre-Deploy.

## 8. Se precisar interromper a operação

Use **Suspender** no Admin: os registros são preservados e o ERP continua disponível. Resolva pedidos confirmados e respectivos saldos antes de retirar código. Não exclua tabelas `ecom_*`, não desative a proteção de contratos e não restaure saldos antigos por cima de operações reais. Veja o procedimento detalhado no relatório.

## 9. Arquivos compactados do frontend

`frontend/ecommerce/dist` já contém JS/CSS minificados. Não precisa instalar compilador nem acrescentar build ao Render. Os fontes legíveis também estão incluídos.

Para regenerá-los futuramente após editar os fontes, somente em desenvolvimento:

```sh
npx --yes esbuild@0.28.2 frontend/ecommerce/admin.js frontend/ecommerce/integracao.js frontend/ecommerce/loja.js frontend/ecommerce/painel.js frontend/ecommerce/ui.js frontend/ecommerce/loja.css frontend/ecommerce/painel.css --outdir=frontend/ecommerce/dist --minify --target=es2022 --legal-comments=none
```

Regere e envie `dist` junto com os fontes alterados. O servidor prioriza esses arquivos compactados, mantendo os mesmos endereços públicos.
