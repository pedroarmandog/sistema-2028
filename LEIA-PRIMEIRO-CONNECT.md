# PetHub Connect — arquivos completos

Implementação local de MCP remoto com OAuth individual e consultas somente de leitura do ERP. Não foi publicada em produção nem conectada a uma conta real do ChatGPT/Claude nesta entrega.

## 1. Colocar os arquivos no projeto

Guarde uma cópia dos três arquivos existentes que serão substituídos:
- `backend/app.js`
- `frontend/sidebar-component/sidebar.html`
- `frontend/painel-admin/admin-dashboard.html`

O pacote foi gerado sobre a cópia disponível nesta conversa; não foi comparado ao commit atual de produção. Se esses três arquivos receberam alterações fora desta conversa, confira o diff incluído antes de substituí-los, para preservar mudanças mais recentes.

Extraia o ZIP na pasta principal do PetHub, onde fica o `package.json`, preservando as pastas `backend`, `frontend` e `tests`. Não existe instalador para Windows. O ZIP não substitui o `package.json` nem o lock da raiz, nem os arquivos do WhatsApp/IA.

## 2. Configuração no Render

Acrescente esta variável de ambiente, sem alterar as chaves JWT existentes:

```text
CONNECT_ORIGIN=https://pethub-api-wdna.onrender.com
```

No **Build Command**, mantenha seu comando atual e acrescente ao final:

```bash
&& npm ci --prefix backend/connect --omit=dev
```

O SDK oficial possui manifesto e lock próprios em `backend/connect`. Não execute `npm install` na raiz para esta funcionalidade. A instalação isolada preserva as dependências atuais do ERP e do WhatsApp.

Antes da primeira preparação em produção, faça backup/exportação do banco pelo procedimento que você utiliza. Não realizei backup nem alteração no banco real.

No **Pre-Deploy Command**, mantenha todos os comandos atuais e acrescente:

```bash
&& node backend/scripts/preparar-connect.js
```

Alternativamente, depois de publicar os arquivos, execute uma vez no Shell do Render:

```bash
node backend/scripts/preparar-connect.js
```

A preparação cria 8 tabelas próprias com prefixo `connect_`. Não altera cadastros, saldos ou tabelas do ERP. Pode ser repetida. Se encontrar uma dessas tabelas com estrutura incompatível, interrompe sem alterar essa tabela. DDLs já concluídos podem permanecer em uma falha parcial; confira o log antes de repetir.

Sem a variável ou a preparação, somente o Connect fica indisponível; o bootstrap do ERP continua independente.

## 3. Habilitar por empresa

1. Abra seu Admin Dashboard → **PetHub Connect — Integração MCP**.
2. Localize a empresa, marque a habilitação, selecione os módulos e salve.
3. Entre no ERP da empresa → **Integrações**, logo abaixo de Configuração.
4. Confira os módulos permitidos e as instruções do cartão ChatGPT, Claude ou Outras IAs.

Nenhuma cobrança automática foi criada. Todas as empresas começam sem o Connect habilitado.

## 4. Conectar uma plataforma

Endpoint MCP real:

```text
https://pethub-api-wdna.onrender.com/mcp
```

A conexão começa na plataforma externa. O PetHub não consegue conectar sua conta de IA apenas pelo botão local: esse botão apresenta o endereço e as instruções reais.

- ChatGPT: na interface atual documentada, abra **Plugins → + → Adicionar servidor MCP personalizado**, informe o endereço e selecione OAuth. A disponibilidade depende do plano e das permissões do workspace; não se garante que toda conta tenha essa opção. Interfaces anteriores podem apresentar Apps nas configurações.
- Claude: **Configurações → Conectores → Adicionar conector personalizado**, informe o endpoint e siga a autorização OAuth.
- Outros: cliente remoto com Streamable HTTP, descoberta OAuth, registro dinâmico de cliente público, `resource`, `state` e PKCE S256. Não aceita senha dentro do chat, SQL livre, stdio ou callback HTTP/loopback.

A autorização abre uma página HTTPS do PetHub, identifica a empresa da sessão, mostra o aplicativo e o destino de retorno e exige seleção de módulos e consentimento. Não forneça a senha do PetHub na conversa com a IA. A tela do PetHub pode solicitar o login pelo endpoint existente.

Depois, atualize **Minhas conexões**. Os estados descrevem a autorização e a última consulta, não uma conexão de rede permanente. **Testar integração** verifica a autorização existente e consulta o catálogo no PetHub; a confirmação do lado do ChatGPT/Claude é uma consulta feita na plataforma externa.

## 5. Uso e limites

Peça à IA para começar por `consultar_catalogo_dados`, respeitar as definições das métricas e percorrer as páginas indicadas em `mais/proximo_offset`. Existem 30 conjuntos de dados e até 33 ferramentas, conforme as permissões.

Exemplo:

> Consulte meus contratos ativos de banho, cruze clientes e pets autorizados e apresente os serviços contratados, consumidos e restantes. Inclua vencimentos e informe o período consultado. Separe valor contratado de pagamentos efetivamente recebidos.

Os arquivos e gráficos são gerados pela própria plataforma de IA, conforme os recursos da conta. Não há chamadas às APIs pagas da OpenAI ou Anthropic. Consultas e auditoria consomem recursos do Render/TiDB já utilizados pelo ERP; limites de consultas não são um teto de cobrança desses provedores.

## 6. Revogação e retorno à versão anterior

A empresa pode revogar cada autorização em Integrações. Desabilitar a empresa no Admin bloqueia todas as suas consultas MCP. Reduzir permissões é imediato na próxima validação; ampliar requer nova autorização.

Para retirar o módulo, desabilite-o nas empresas e restaure as três cópias anteriores dos arquivos substituídos. Preserve as tabelas novas para histórico; não execute DROP. Nenhum rollback de dados operacionais é necessário, pois o módulo não escreve nesses dados.

## 7. Testes

Foram aprovados 16 testes novos, incluindo HTTP/OAuth, SDK MCP oficial, três empresas, permissões, revogação, rotação, consultas reais em banco de testes e interface DOM. A regressão ampla aprovou 420 de 421 testes. A falha restante já ocorria antes do Connect: um instalador antigo da IA rejeita o hash do WhatsApp atualizado. Não execute esse instalador para instalar o Connect. Consulte o relatório para a evidência e os limites da validação.

Para reproduzir os testes novos, use Node 24 e as dependências normais do projeto:

```bash
npm ci --prefix backend/connect --omit=dev
npm ci --prefix tests/connect
node --test --test-concurrency=1 tests/connect/*.test.cjs
```

O segundo manifesto instala somente ferramentas de teste, separadamente da raiz. Os testes usam SQLite em memória e contas fictícias; não apontam para o TiDB de produção.
