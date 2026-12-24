# PetHub Sales AI — correção da conexão e QR Code (v48)

Atualização de 24/12/2026 sobre o módulo Sales AI v47 já instalado.

## O que foi corrigido

O clique em **Conectar / gerar QR** inicia diretamente a solicitação comercial. Ele não depende mais de `window.confirm`, que pode ser suprimido pelo navegador. Desconectar e esquecer autenticação continuam exigindo confirmação, agora em um modal acessível da própria página.

A tela mostra imediatamente que a tentativa começou, indica a etapa atual e mantém o erro visível com código de diagnóstico. O botão evita cliques duplicados durante a conexão; há atualização automática de estado e um botão Atualizar status.

O endpoint de conexão responde **202** rapidamente. A importação da biblioteca, a leitura da autenticação, a consulta do protocolo e o recebimento do QR acontecem em segundo plano. Assim, a requisição não fica aguardando o pareamento do celular.

O backend preserva os erros em vez de apagá-los ao fechar o socket. Os logs do Render identificam os eventos com `[Sales AI WhatsApp]`, sem incluir QR bruto, credenciais, chave de criptografia ou conteúdo das mensagens. As consultas de protocolo e as etapas de inicialização têm prazo. Se o socket não fornecer QR nem confirmar conexão em 45 segundos após sua abertura, é encerrado com erro visível; os preparativos anteriores podem levar mais alguns segundos. O resolvedor de protocolo é exclusivo comercial, sem compartilhar os caches das empresas.

QR e estado de conexão usam uma fila de controle separada da sincronização de conversas; importar histórico não pode atrasar a exibição do QR. Recomeço de pareamento 515 preserva autenticação; eventos de sockets antigos são ignorados. As reconexões recuperáveis são limitadas, com intervalo progressivo. Credenciais comerciais ilegíveis são preservadas e geram `AUTH_DECRYPT`, sem apagamento automático.

Também foi corrigido o limite de expiração de locks comerciais: uma reserva já vencida no instante atual pode ser readquirida, inclusive após a liberação de um upload no mesmo milissegundo. Não altera o armazenamento ou as sessões de clientes do ERP.

**Os logs enviados mostravam somente aquisição/liberação de conexões do banco. Eles não permitem afirmar qual falha ocorreu naquele clique.** Esta correção resolve os caminhos silenciosos identificados no código e torna eventual falha de rede/protocolo/credencial diagnosticável.

## Instalação

Mantenha as variáveis `SALES_AI_ENABLED`, `SALES_AI_SUPER_ADMIN_IDS` e `SALES_AI_ENCRYPTION_KEY` que já configurou. **Não gere outra chave de criptografia e não apague a sessão por rotina.** Não há SQL, migration ou dependência nova nesta atualização.

Faça backup e substitua estes arquivos, preservando seus caminhos:

1. `backend/salesAI/whatsapp.js`
2. `backend/salesAI/rotas.js`
3. `backend/salesAI/midias.js`
4. `frontend/painel-admin/sales-ai/app.js`
5. `frontend/painel-admin/sales-ai/index.html`

Adicione também o arquivo novo, necessário para a conexão:

6. `backend/salesAI/protocolo.js`

Publique todos juntos pelo fluxo habitual do projeto e aguarde o deploy terminar. Depois use Ctrl+F5 na tela Sales AI. O HTML referencia a nova versão `20261224-qr48` do JavaScript para evitar código antigo em cache.

O pacote possui também instalador opcional com conferência e backup, para executar fora da pasta do projeto:

```bash
python3 instalar-v48.py /caminho/do/projeto
python3 instalar-v48.py /caminho/do/projeto --aplicar
```

O primeiro comando apenas confere. Se algum arquivo-base estiver diferente do GitHub utilizado nesta entrega, o instalador recusa escrever. Nesse caso revise `CORRECOES-v48.patch` antes de integrar. Não substitua versões posteriores de outros trabalhos sem revisar.

## Como verificar depois de publicar

1. Abra Super Admin → PetHub Sales AI → Conexão WhatsApp.
2. Clique uma vez em Conectar / gerar QR. A tela deverá mostrar Conectando e a etapa atual, sem abrir confirmação nativa.
3. Quando o QR aparecer, escaneie em WhatsApp → Aparelhos conectados. Uma sessão válida existente pode reconectar diretamente, sem outro QR.
4. Confira o número e o estado conectado. Conectar não ativa campanhas nem dispara mensagens.
5. Se não concluir, o erro continuará visível. No Render filtre por `[Sales AI WhatsApp]`. Copie o código/etapa e as linhas correspondentes, sem enviar segredos ou o próprio QR.

Exemplos de diagnóstico:

- `PRAZO_CARREGANDO_BAILEYS`: importação não terminou no prazo.
- `PRAZO_QR`: o socket não recebeu QR/conexão no prazo.
- `AUTH_DECRYPT`: autenticação comercial não pôde ser lida com a chave atual. Confira se manteve a chave original; esquecer autenticação afeta somente o Sales AI e exige novo pareamento.
- `WHATSAPP_403`, `WHATSAPP_440` ou `WHATSAPP_500`: o serviço encerrou a conexão, com credenciais preservadas para revisão.
- Uma sessão já em uso por outra instância apresenta erro de ocupação, em vez de iniciar dois sockets.

## Validação

**83 testes passaram: 56 do Sales AI e 27 regressões existentes de WhatsApp dos clientes.** Incluem clique sem confirmação nativa, POST 202 antes de terminar a conexão, QR assíncrono, erro persistente com nova tentativa, confirmação de exclusão, consulta de protocolo com timeout/fallback, QR durante histórico bloqueado, cancelamento durante a importação, credencial ilegível, ausência de QR, reinício 515, autenticação persistida e isolamento. Permanecem passando CRM, campanhas, limites da Groq e demais testes anteriores do módulo.

Os testes usam SQLite em memória, HTTP/DOM e sockets/fornecedores simulados. Nenhuma mensagem real foi enviada. Não houve pareamento real no celular, acesso à sua conta Groq/R2 ou publicação no Render nesta execução. O funcionamento real da conexão deve ser conferido no serviço após o deploy.

O arquivo `backend/services/whatsappService.js` dos clientes permaneceu idêntico ao GitHub, blob SHA `93455b30fddc40b5f1c4704e05deb9dd0c5ad54a`. Não foram modificados `backend/app.js`, autenticação administrativa, tabelas, sessões ou configurações das empresas.

Resultados e testes novos/atualizados estão em `verificacao/`. Para reproduzir com os testes anteriores do projeto, use Node 22.13+/24 e JSDOM 26.1.0 no ambiente de testes; nenhuma dependência de produção foi modificada.

## Reversão

Restaure os cinco arquivos substituídos pelo backup e retire `backend/salesAI/protocolo.js` depois de restaurar o `whatsapp.js` anterior. Nenhuma reversão de banco ou alteração de chave é necessária. As credenciais comerciais e todas as sessões das empresas permanecem preservadas.
