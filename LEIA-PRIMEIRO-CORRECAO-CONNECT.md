# Correção de inicialização e menu — PetHub Connect v2

Este pacote complementa o PetHub Connect v1. Contém arquivos completos para copiar na raiz do projeto. Não usa instalador de Windows. Não substitui `backend/app.js`, autenticação, WhatsApp, dados ou o package.json da raiz.

## 1. Copiar e publicar

Extraia as pastas `backend`, `frontend` e `tests` na raiz do projeto e substitua os arquivos correspondentes. O arquivo de navegação e os manifestos do SDK são incluídos para evitar dependências de arquivos ausentes na publicação; seu conteúdo foi preservado.

O endereço de script incorreto `/frontend/inject-sidebar.js` foi substituído por `/sidebar-component/sidebar-navigation.js`. O carregador reaproveitado não inicia polling do Dashboard e usa caminhos a partir da raiz.

## 2. Instalar o SDK no Render

A variável CONNECT_ORIGIN configura o endereço público, mas não instala o SDK. A dependência tem manifesto próprio em `backend/connect`.

No Build Command do Render, preserve seu comando atual e acrescente:

```bash
&& npm ci --prefix backend/connect --omit=dev
```

Publique com um novo build para que a instalação ocorra. Não basta apenas salvar a variável ou reutilizar um build que não instalou essa pasta.

Se precisar verificar a instalação manualmente no Shell do Render, o comando é:

```bash
npm ci --prefix backend/connect --omit=dev
```

Mantenha o comando no build para persistir o procedimento nas próximas publicações. Ele usa somente o manifesto do Connect, sem reescrever as dependências da raiz/WhatsApp.

## 3. Verificar a configuração

O valor deve continuar sendo:

```text
CONNECT_ORIGIN=https://pethub-api-wdna.onrender.com
```

Não coloque `/mcp`, aspas, usuário/senha ou outro caminho nesse valor.

## 4. Diagnóstico se continuar 503

Depois de publicar estes arquivos, execute no Shell do Render:

```bash
node backend/scripts/diagnosticar-connect.js
```

Copie a linha `DIAGNOSTICO_CONNECT:`. O script verifica origem, SDK e carregamento dos arquivos do módulo sem consultar o banco nem mostrar valores de ambiente, senhas, tokens ou credenciais.

As respostas agora diferenciam:

| Código | Ação |
|---|---|
| CONNECT_CONFIG_PENDING | Configurar a variável no serviço do backend. |
| CONNECT_ORIGIN_INVALID | Corrigir o formato da origem HTTPS. |
| CONNECT_SDK_PENDING | Instalar o SDK pelo build do prefixo backend/connect. |
| CONNECT_DEPENDENCY_MISSING | Consultar diagnóstico de arquivos/dependências. |
| CONNECT_INIT_FAILED | Consultar diagnóstico e log `[Connect]` para a etapa da falha. |
| CONNECT_SCHEMA_PENDING | Executar a preparação original do banco. |

Se o diagnóstico passar mas a API informar preparação pendente, use o procedimento e backup previstos na entrega v1 e execute:

```bash
node backend/scripts/preparar-connect.js
```

Não há nova migration nesta correção. Não repita migrações de outros módulos para tentar resolver este problema.

## 5. O que foi confirmado

O 404/MIME foi reproduzido: a URL antiga devolvia HTML de erro em vez de JavaScript. O endereço corrigido retorna JavaScript no teste HTTP.

O 503 do Render ainda não tem causa exata confirmada. O trecho de logs enviado contém atividade do banco e WhatsApp, mas não a exceção do Connect. SDK ausente e origem inválida foram reproduzidos em testes e agora têm respostas específicas. Não se afirma que o ambiente publicado está corrigido antes de testar após o deploy.

22 testes locais do Connect passaram. Incluem inicialização completa por HTTP, autenticação, três empresas, rotação/revogação, consultas, menu e apresentação de falha. Nenhum teste alterou o banco de produção ou uma sessão real.
