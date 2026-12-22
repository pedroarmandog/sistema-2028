# PetHub Sales AI — v47

Implementação preparada em 22/12/2026 para `pedroarmandog/sistema-2028`.
**Não publicada em produção. Nenhum WhatsApp real foi conectado, nenhuma campanha real foi ativada e nenhuma mensagem foi enviada nos testes.**

## O que foi entregue

Módulo comercial exclusivo do painel administrativo, com onze abas: visão geral, conversas, leads, funil de vendas, campanhas, automação de follow-ups, biblioteca de mensagens e mídias, inteligência artificial, relatórios, configurações e conexão WhatsApp. O simulador fica na aba Inteligência artificial.

O CRM permite cadastro e edição, autorização com evidência, marcação de contatos pessoais, pausa individual, histórico, observações, etiquetas, interesse e datas. Importação CSV/XLSX tem mapeamento de colunas, prévia, validação, duplicidades e confirmação de atualização. Importação nunca agenda envios. Descadastros anteriores são preservados; nova autorização expressa possui ação específica e fica auditada.

O funil tem as doze etapas solicitadas e permite arrastar cards ou usar o seletor acessível. Alterar um lead interrompe sua sequência para evitar execução de instruções antigas. Para iniciar outra sequência após uma resposta ou mudança comercial, selecione o lead revisado em uma nova campanha ou duplique uma campanha encerrada. Retomar uma campanha pausada não reativa automaticamente leads que já responderam.

Campanhas são salvas como rascunho e exigem ativação explícita. Possuem público selecionado, janela comercial, dias permitidos, início programado, limite diário e máximo de tentativas. O editor visual de sequências permite texto, links, múltiplas mídias, voz OGG/Opus, atrasos em horas (24 horas = 1 dia), horários específicos, dias, condições de etapa e conteúdos ordenados. Os intervalos das etapas são contados após o envio da etapa anterior; o primeiro é contado a partir da ativação/data inicial. O intervalo entre conteúdos é configurável.

A fila comercial persiste no banco, trabalha com exclusão mútua por lease e ID estável por conteúdo, revalida consentimento/revisão/estado antes do envio e cancela a sequência quando chega uma resposta. Uma mensagem enviada pelo celular assume manualmente o contato. Resultados de envio incertos ficam para revisão humana, sem reenvio automático. Após indisponibilidade não há disparo de todo o acúmulo: tarefas atrasadas são reagendadas e o worker processa no máximo um conteúdo por ciclo, com intervalo global.

IA e Whisper usam somente `api.groq.com`, sem SDK novo, compra de plano ou fallback. Há modos manual, copiloto (sugestão para aprovação) e automático. A base comercial, personalidade e permissões são editáveis. Há memória resumida por lead, contexto limitado, orçamento persistente de requisições/tokens/áudio, leitura dos cabeçalhos de limite e encaminhamento humano em 429/falha. A IA não recebe credenciais, ferramentas administrativas ou o cadastro completo do lead. Sugestões de etapas são limitadas a etapas comerciais permitidas. A base e as respostas precisam de revisão comercial: um modelo de linguagem não oferece garantia absoluta de correção.

O simulador usa as mesmas regras de variáveis, consentimento, janelas e sequência para calcular uma linha do tempo, interrompê-la com uma resposta e simular franquia esgotada. Não importa o serviço de WhatsApp. O teste real da Groq dentro do simulador exige confirmação própria e consome franquia, mas não envia mensagens.

## Isolamento do ERP e do WhatsApp

- Socket, autenticação, listeners, reconexão, filas, IDs e tabelas são exclusivos do Sales AI.
- Nenhuma importação de `whatsappService`, `whatsappQueue` ou autenticação das empresas ocorre no módulo comercial.
- Credenciais e Signal keys são armazenadas apenas em `sales_ai_whatsapp_auth`, criptografadas no backend, sem usar pastas de sessões existentes.
- Mídias são privadas, com prefixo `sales-ai/privado/` e catálogo exclusivo. Reutiliza-se apenas o transporte S3 já existente, sem mudar seu código. Não se atribuem arquivos comerciais a uma empresa cliente fictícia.
- As APIs começam em `/api/admin/sales-ai/`, exigem o middleware administrativo existente **e** o ID presente em `SALES_AI_SUPER_ADMIN_IDS`. Tokens de usuário/tutor e administradores fora da lista são negados.
- Desativado por padrão. Sem `SALES_AI_ENABLED=1`, não registra modelos nem inicia worker/socket.
- Os únicos pontos de integração no projeto existente são duas linhas aditivas em `backend/app.js` e um link em `frontend/painel-admin/admin-dashboard.html`. A base corresponde aos arquivos atuais do GitHub consultados para esta entrega. Não inclui a alteração adiada dos horários de planos.

## Custo e limites reais

**Nenhum serviço pago é contratado pelo módulo.** Custo adicional zero depende de a operação permanecer dentro das franquias das contas já existentes. O código não consegue confirmar o tipo de faturamento da sua conta Groq, a franquia restante compartilhada do R2/TiDB ou garantir que terceiros nunca cobrem. Antes de habilitar, confira esses painéis, mantenha a Groq em conta gratuita sem cobrança habilitada e use os limites do módulo. Não ative faturamento/upgrade para esta operação.

Padrões locais: 20 contatos proativos/dia, 100 mensagens totais/dia, 60 s entre envios, 24 h entre novas tentativas no contato, segunda a sexta 08–18h (America/Sao_Paulo), até 100 MB de mídias comerciais e 8 MB/arquivo. Há teto de 5.000 leads/conversas, 20.000 mensagens armazenadas, 10.000 eventos recentes, 500 linhas/2 MB por importação e 500 contatos por campanha. A IA inicia desativada, com teto local de 40 requisições/dia, 20.000 tokens/dia e 600 segundos estimados de áudio/dia. Estes valores não representam as franquias prometidas pelos fornecedores. Reservas conservadoras de tokens podem bloquear uma chamada antes da franquia real terminar.

Use o botão de limpeza de retenção e remova mídias sem uso para administrar espaço. A retenção de mensagens/logs é de 180 dias por padrão e sua aplicação é manual; arquivos privados são removidos explicitamente. Arquivos referenciados por modelos/campanhas/tarefas não podem ser excluídos sem remover o vínculo. Descadastros são mantidos em cadastro mínimo para não voltar a contatar o mesmo número.

Enquanto o Render estiver suspenso/desligado, não há cron, atendimento IA, conexão ou envios. A implementação não utiliza serviços externos para manter o Render acordado e não promete funcionamento contínuo gratuito.

## Instalação segura

1. Faça backup do projeto e do banco. Extraia este ZIP **fora** da pasta do seu projeto.
2. Confira `ARQUIVOS-v47.md`, `MANIFESTO-v47.json` e `INTEGRACAO-v47.patch`.
3. Para instalar com verificação dos arquivos-base, use Python 3 a partir da pasta extraída:

```bash
python3 instalar-v47.py /caminho/do/seu/projeto
python3 instalar-v47.py /caminho/do/seu/projeto --aplicar
```

O primeiro comando apenas confere. O segundo copia somente os arquivos do manifesto e guarda os arquivos substituídos em `.pethub-sales-ai-backups/`. Se algum arquivo existente tiver mudado, o instalador para antes de escrever. Nesse caso aplique os três acréscimos descritos no patch ao código atual e copie apenas as pastas novas; não substitua cegamente um `app.js` mais recente.

Também é possível aplicar manualmente: copie as pastas novas `backend/salesAI/`, `frontend/painel-admin/sales-ai/` e, opcionalmente, `tests/sales-ai/`. Nos dois arquivos existentes aplique o patch. Não copie `node_modules`, arquivos `.env` reais ou as pastas de verificação para a produção.

4. Configure as variáveis abaixo no serviço já existente. Não publique chaves no GitHub.
5. Publique pelo fluxo habitual do Render. O módulo começa com **pausa geral ligada**, sem campanhas ativas e com IA desativada.
6. Acesse Super Admin → PetHub Sales AI, usando um administrador da lista autorizada. Um usuário de empresa cliente não terá acesso às APIs, mesmo conhecendo a URL.

### Variáveis de ambiente

| Variável | Uso |
| --- | --- |
| `SALES_AI_ENABLED=1` | Habilita exclusivamente o novo módulo; ausente/0 mantém desligado. |
| `SALES_AI_SUPER_ADMIN_IDS=1` | IDs reais dos seus administradores autorizados, separados por vírgula. O `1` é exemplo, não a identificação presumida da sua conta. |
| `SALES_AI_ENCRYPTION_KEY` | Chave exclusiva de 32 bytes em base64, persistente entre deploys. Não reutilize o segredo JWT nem troque a chave após armazenar sessões. |
| `SALES_AI_GROQ_KEY` | Opcional; alternativa à chave cadastrada pela interface, criptografada no banco. |
| `SALES_AI_FFMPEG_PATH` | Opcional; caminho absoluto de um FFmpeg já disponível, para converter áudio em OGG/Opus. Não instala programas nem serviços pagos. |
| `MEDIA_S3_BUCKET`, `MEDIA_S3_ENDPOINT`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY`, `MEDIA_S3_REGION` | Variáveis existentes do armazenamento permanente R2/S3; reutilize suas configurações válidas. Mídias não são gravadas no disco temporário do Render. |

Gere a chave uma vez, em computador confiável, e guarde-a junto ao seu backup de configuração:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

As variáveis já existentes de banco e `JWT_SECRET` permanecem como estão. Nenhuma dependência de produção foi adicionada ou atualizada. Reutiliza Express, Sequelize, Baileys, pino, qrcode, multer, xlsx, file-type e o cliente S3 já presentes. Node 22.13+/24 é necessário apenas para o adaptador SQLite integrado usado nos testes.

## Migração e novas tabelas

A migração `backend/salesAI/migracao.js` é aditiva e idempotente, sem `alter`/`force` nem alteração de tabelas do ERP. A inicialização habilitada a executa e só então inicia o módulo. Erros deixam o Sales AI indisponível, sem derrubar a inicialização do ERP. Também pode ser executada separadamente, no ambiente configurado do backend:

```bash
node backend/salesAI/migracao.js
```

Tabelas novas: `sales_ai_settings`, `sales_ai_leads`, `sales_ai_conversations`, `sales_ai_messages`, `sales_ai_campaigns`, `sales_ai_enrollments`, `sales_ai_followups`, `sales_ai_templates`, `sales_ai_media`, `sales_ai_whatsapp_auth`, `sales_ai_usage`, `sales_ai_logs`, `sales_ai_leases`.

Não existe migração destrutiva automática. A função `descer` exige `confirmar:true` e só deve ser utilizada conscientemente depois de exportar/guardar os dados comerciais.

## Conectar o WhatsApp comercial

1. Abra Conexão WhatsApp e clique Conectar / gerar QR. Confirme a operação comercial.
2. No WhatsApp do número comercial, abra Aparelhos conectados e escaneie este QR.
3. Confira o número e o status. Use preferencialmente um número comercial diferente dos usados pelas empresas.
4. A conexão tentará recuperar falhas temporárias. Se a sessão for revogada, será necessário novo QR. Ao reiniciar o backend, autenticação comercial válida pode ser restaurada.
5. “Desconectar” preserva credenciais mas desliga a restauração automática até conectar novamente; “Esquecer autenticação” remove somente as credenciais comerciais.
6. O histórico recebido pode ser parcial. O módulo limita cada lote de sincronização a 500 conversas e 2.000 mensagens para proteger memória/banco. Baileys não garante todo o histórico antigo; complemente as negociações manualmente.
7. Em Conversas selecione e importe apenas negociações comerciais. Isso não habilita autorização nem campanhas. Contatos não importados e grupos não são abordados automaticamente.

## Configurar Groq e Whisper

1. Na sua conta gratuita da Groq, obtenha uma chave. Não habilite pagamento/upgrade para este módulo.
2. Cadastre-a em Inteligência artificial ou na variável exclusiva indicada acima.
3. Registre sua confirmação de conta gratuita, habilite a IA, salve e consulte os modelos disponíveis na própria conta. Escolha um modelo de chat compatível com resposta JSON.
4. Preencha a base comercial com informações reais: funcionalidades disponíveis/indisponíveis, preços, teste, descontos autorizados, pagamentos e links. Nada disso é inventado como configuração padrão.
5. Defina limites abaixo das franquias efetivamente disponíveis na sua conta. Elas são compartilhadas por organização e podem mudar. O painel mostra requisições, tokens, modelo, segundos de áudio e cabeçalhos de renovação quando fornecidos; não inventa um horário de reset.
6. Teste no simulador. Para começar, use Copiloto no lead; a sugestão só vai ao WhatsApp depois de revisar e confirmar.
7. Para Whisper, habilite transcrição. Áudio recebido deve estar disponível no armazenamento privado; falha de download, formato, franquia ou transcrição deixa o atendimento com humano. Mensagem de voz de saída requer OGG/Opus; sem FFmpeg use esse formato ou envie o áudio como arquivo.

## Criar a primeira campanha

1. Cadastre ou importe poucos leads autorizados. Confira telefone, origem, evidência e a indicação “não pessoal”. Retire a pausa individual somente dos contatos escolhidos.
2. Configure variáveis e alternativas. Variável sem informação bloqueia ativação/envio, evitando chaves `{{...}}` soltas.
3. Cadastre seus textos e importe suas imagens/áudios/vídeos/PDFs em Biblioteca. Confira a reprodução antes de salvar.
4. Crie a campanha e escolha explicitamente o público e a sequência. Uma etapa pode conter vários conteúdos e mídias. Para enviar texto e áudio, crie dois conteúdos distintos.
5. Revise a sequência no simulador e salve o rascunho. Configure os limites e os horários da sua operação.
6. Conecte o WhatsApp comercial. Quando estiver pronto, retire a pausa geral em Configurações e clique Iniciar na campanha, confirmando a operação.
7. Respostas cancelam a sequência. Assuma manualmente qualquer conversa para interromper IA e follow-ups. “Sair”, descadastro e recusa de interesse bloqueiam novos follow-ups. Conversão e perda também os bloqueiam conforme a regra configurada.
8. Depois de uma falha com estado “incerto”, confira a conversa real antes de decidir novo envio manual. Nunca duplique automaticamente o conteúdo para tentar “compensar” uma falha.

## Validação executada e seus limites

**69 testes automatizados passaram:** 42 do Sales AI (SQLite em memória, HTTP, DOM/JSDOM e Baileys/Groq/S3 simulados) e 27 regressões existentes do protocolo/ponte WhatsApp dos clientes. Foram verificados: negação a visitante/empresa/tutor/admin fora da lista; CSV/XLSX; importação sem disparo; duplicidades e descadastro; confirmação de ativação; pausa/retomada/edição; respostas e intervenção humana; cotas; recuperação de tarefas; limite de IA e 429; Whisper; simulador; dois sockets comerciais concorrentes; autenticação persistida; mídias privadas; onze abas e formulários.

O código atual do WhatsApp dos clientes foi comparado ao GitHub e permaneceu igual. Foram modificados apenas os dois pontos de entrada listados; não foi executada uma regressão integral de todos os módulos do ERP. Consulte `verificacao/` para os resultados.

Não foram realizados pareamento real no celular, chamadas reais à Groq/R2, migração em TiDB de produção, teste de cobrança, validação visual em navegador real ou deploy. Faça a conferência inicial com seu número de teste e um lead fictício, sem incluir clientes reais em campanhas. Testes automatizados não substituem a verificação no seu ambiente real.

Para reproduzir localmente, é necessário o `node_modules` normal do projeto e JSDOM 26.1.0 para os testes de interface (somente desenvolvimento, não foi alterado `package.json`). Se não o possuir, instale-o em ambiente de testes, sem alterar o lock de produção:

```bash
npm install --no-save --package-lock=false --ignore-scripts jsdom@26.1.0
node --test tests/sales-ai/*.test.cjs tests/whatsapp-protocolo.test.cjs tests/pethub-ia-whatsapp.test.cjs
```

## Atualização e reversão

Antes de futuras atualizações, ative a pausa geral e guarde a chave de criptografia e o backup das tabelas comerciais. Para desligar com segurança, desconecte o WhatsApp comercial no próprio módulo e defina `SALES_AI_ENABLED=0`; reinicie o serviço.

Para reverter o código, restaure os dois arquivos existentes a partir do backup do instalador ou reverta somente o commit desta entrega. Remova as pastas novas após retirar os dois acréscimos de inicialização e o link. Não remova alterações de outros módulos que tenham sido feitas posteriormente. As tabelas e mídias comerciais podem permanecer preservadas, inacessíveis pelo módulo desligado. A reversão não exige apagar sessões, dados ou tabelas de empresas clientes.

## Referências técnicas consultadas

- Groq: https://console.groq.com/docs/rate-limits
- Groq / Whisper: https://console.groq.com/docs/speech-to-text
- Baileys: https://baileys.wiki/concepts/socket-config
- Baileys / autenticação: https://github.com/WhiskeySockets/docs/blob/main/authentication/session-management.mdx

Consulte o console das suas contas para a franquia vigente e restante; não trate exemplos de limites publicados como garantia da sua conta.
