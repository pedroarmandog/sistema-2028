# PetHub Sales AI — correção do perfil de conexão / erro 428 (v49)

Atualização de 24/12/2026 sobre a v48 já instalada.

## Diagnóstico

A captura mostra que o Sales AI encerrou a tentativa com `WHATSAPP_428`. Esse código indica uma conexão encerrada; isoladamente não identifica todas as possíveis causas. O trecho de log anexado contém principalmente consultas do banco e eventos do WhatsApp da empresa 1, que chega ao estado pronto para envio; não contém as etapas completas do socket comercial antes da falha. Não há evidência nesse trecho de compartilhamento de sessão entre a empresa e o Sales AI.

A revisão identificou uma diferença concreta na configuração entregue: o Sales AI usava `Browsers.macOS("Desktop")` com `syncFullHistory:true`, enquanto o serviço de clientes usa o perfil Chrome. Há relatos de reprodução no repositório oficial do Baileys de rejeição 428 antes do QR ao usar Desktop nas versões 7.0.0-rc, incluindo o perfil macOS. O pacote do projeto usa 7.0.0-rc14.

Esta correção altera exclusivamente o perfil comercial para `Browsers.macOS("Chrome")`. `syncFullHistory:true` permanece habilitado para receber o histórico que o WhatsApp disponibilizar. Não existe garantia de obtenção de todo o histórico antigo.

## Aplicar

1. Guarde uma cópia de `backend/salesAI/whatsapp.js` atual.
2. Substitua **somente esse arquivo** pelo correspondente deste pacote, mantendo as pastas.
3. Publique o projeto no Render pelo fluxo habitual e aguarde o deploy terminar.
4. Abra PetHub Sales AI → Conexão WhatsApp. Uma tentativa pode iniciar automaticamente se a restauração já estiver habilitada. Caso necessário, clique uma vez em Conectar / gerar QR.
5. Quando o QR estiver disponível, escaneie em WhatsApp → Aparelhos conectados. Uma autenticação já válida pode reconectar sem outro QR.

**Mantenha a chave de criptografia e as credenciais atuais. Não é necessário usar Esquecer autenticação nem alterar variáveis, executar SQL ou atualizar dependências.**

O arquivo é completo, obtido da versão atual do seu repositório com somente a alteração de perfil e seus comentários explicativos. O patch `CORRECAO-v49.patch` mostra exatamente a diferença, caso tenha outras alterações locais a preservar.

## Escopo e isolamento

- Um arquivo de produção substituído: `backend/salesAI/whatsapp.js`.
- Sem mudanças em `backend/services/whatsappService.js`, filas, credenciais ou tabelas das empresas.
- Sem mudança na versão instalada de Baileys, `package.json`, banco ou UI.
- Mantém sessão comercial, criptografia, limites de reconexão e mensagens de diagnóstico da v48.
- Nenhuma campanha é ativada por esta atualização; nenhum teste enviou mensagens reais.

## Verificação

85 testes automatizados aprovados: 58 do Sales AI e 27 regressões existentes de protocolo/integração WhatsApp dos clientes. Os novos testes verificam que o socket comercial recebe Chrome, que o histórico continua habilitado e que um transporte simulado que rejeita Desktop com 428 aceita a configuração Web e emite um QR fictício.

São testes com fornecedores/sockets simulados. Não reproduzem o servidor real do WhatsApp e não comprovam, por si, o pareamento no Render. Não houve publicação, pareamento real, consulta ao seu banco ou exclusão de autenticação nesta execução.

Se o erro persistir após aplicar o arquivo e concluir o deploy, copie as linhas `[Sales AI WhatsApp]` desde `solicitação=conectar` até o encerramento, com a etapa e o código. Isso permite distinguir outra causa de rede/protocolo sem apagar credenciais. Não envie chaves, senhas nem o QR.

O blob SHA do serviço de clientes permaneceu `93455b30fddc40b5f1c4704e05deb9dd0c5ad54a`.

## Reverter

Restaure o único arquivo pelo backup e publique novamente. Nenhuma reversão de banco ou troca de chave é necessária. O perfil Desktop anterior volta a ser utilizado ao reverter.

## Referências

Relatos primários consultados em 24/12/2026:

- https://github.com/WhiskeySockets/Baileys/issues/2671
- https://github.com/WhiskeySockets/Baileys/issues/2677
