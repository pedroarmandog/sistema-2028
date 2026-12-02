# PetHub Connect — autorização individual (v4)

A ativação comercial da empresa continua independente da autorização do usuário.
O pacote acrescenta **Gerenciar usuários do Connect** ao Admin. Não promove usuários a administradores nem altera permissões do ERP.

## Aplicar

1. Faça backup do banco e dos arquivos atuais do projeto.
2. Extraia o ZIP e copie as pastas `backend` e `frontend` sobre o projeto, preservando os caminhos. Os arquivos são completos, sem instalador. Aplique todos juntos e publique no Render pelo fluxo de deploy habitual.
3. No Shell do Render, na raiz do projeto, execute:

```bash
node backend/scripts/preparar-connect.js
```

A preparação agora verifica/cria **9 tabelas próprias do Connect**, incluindo a nova `connect_acessos_usuarios`. Não apaga tabelas, não usa `force`/`alter`, não atribui registros antigos e não concede permissões automaticamente. Se uma estrutura existente estiver incompatível, interrompe com erro em vez de tentar reconstruí-la.

4. Abra **Admin Dashboard → PetHub Connect → empresa arca de noe (ID 90002) → Gerenciar usuários do Connect**.
5. Confira o nome e o ID do Gustavo. Marque **Autorizar este usuário no Connect**, selecione os módulos que você aprova e clique **Salvar usuário**. Aguarde **Autorização salva e confirmada**. A empresa também precisa permanecer ativa e com os módulos correspondentes salvos.
6. Na sessão do Gustavo, abra a Central de Integrações e clique **Atualizar conexões**. Se o navegador mantiver código antigo, faça uma atualização forçada (Ctrl+Shift+R). O endereço do script desta entrega termina em `ui.js?v=4`.
7. Com módulos efetivos autorizados, **Conectar / instruções** abre o endereço MCP e as instruções. A conexão OAuth é iniciada no cliente de IA e exige consentimento individual no PetHub. Ativar o módulo não cria uma conexão automaticamente.

Se um módulo não estiver disponível para selecionar, confira as permissões explícitas desse usuário no ERP e os módulos salvos da empresa. A concessão do Connect não supera restrições explícitas do ERP. Usuários inativos não podem receber acesso.

## Diagnóstico opcional, somente leitura

Se ainda houver bloqueio após a preparação e o salvamento, execute (o primeiro número é o ID do usuário; o segundo, o ID da empresa):

```bash
node backend/scripts/diagnosticar-connect-usuario.js 90002 90002
```

Envie somente a linha `DIAGNOSTICO_CONNECT_USUARIO:`. O script informa grupo, formato das permissões e módulos efetivos; não imprime senhas, tokens, cookies ou dados de clientes. Confirme o ID do Gustavo antes de executar.

## Compatibilidade

Não há mudança nas dependências ou variáveis de ambiente desta entrega. Mantenha as configurações e a instalação do SDK do Connect já usadas no deploy anterior. O pacote não modifica WhatsApp, R2, autenticação de login, estoque, financeiro ou cadastros de negócio.

A tabela individual é opcional para autorizações já reconhecidas pelo ERP. Sua ausência não concede módulos a usuários comuns e bloqueia a gravação de novas concessões com uma orientação de preparação. Erros de banco na leitura de uma concessão não geram acesso por fallback.

O código foi validado localmente com empresas fictícias. A execução da preparação e a confirmação na conta real são etapas de publicação; não foram feitas remotamente por esta conversa.
