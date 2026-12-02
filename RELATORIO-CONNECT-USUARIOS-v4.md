# Relatório técnico — PetHub Connect v4

Data: 2 de dezembro de 2026.

## Evidência e causa

A captura mostra empresa habilitada, mas a Central informa “Nenhum módulo autorizado para seu usuário”. A lista de rede enviada mostra `/api/connect/status` retornando HTTP 200. Ela não contém o JSON da resposta nem confirma o grupo/permissões atuais do Gustavo; portanto não comprova falta de tabela ou erro de transporte.

A inspeção identificou uma incompatibilidade reproduzível: `empresaPainelController.js` cria o primeiro usuário como `grupoUsuario: "Usuario"`, `permissoes: []`. O Connect não reconhecia módulos para esse perfil, mesmo com o add-on e módulos da empresa ativos. O ERP possui comportamento legado para permissões vazias. A solução exige aprovação individual explícita pelo Admin para o Connect, sem transformar todo usuário legado em administrador.

## Correções

- Perfil de permissões normalizado: lista, mapa booleano e JSON serializado; formato inválido nega acesso. Nomes de papéis administrativos são comparados por igualdade normalizada.
- Usuário comum com permissões vazias continua sem liberação automática no Connect. O Admin pode autorizar módulos expressamente por usuário e empresa. Matrizes explícitas do ERP continuam impondo o limite máximo.
- Flags operacionais legadas não são tratadas como uma matriz de leitura; um papel administrativo reconhecido mantém suas autorizações de leitura quando só possui essas flags. Um usuário comum com flags operacionais não recebe a mesma liberação.
- Nova tabela `connect_acessos_usuarios`: chave composta `(empresa_id, usuario_id)`, estado ativo, módulos, ID do Admin responsável pela última gravação e timestamps. Não contém credenciais. Não é um histórico imutável de alterações.
- API administrativa valida Admin global, empresa, vínculo do usuário, estado ativo e interseção de módulos. A concessão não edita o registro do usuário no ERP.
- Autorizações são verificadas novamente no acesso MCP. Desativação da empresa, revogação individual e redução de permissões bloqueiam consultas correspondentes.
- Admin lista usuários em páginas de 50 registros. Salvamento mostra progresso, erro local ou confirmação por releitura, sem informar sucesso apenas pelo clique.
- Central mostra empresa/usuário/grupo, explica o bloqueio e orienta a autorização no Admin. Atualizar conexões tem progresso e confirmação visíveis. Botões só habilitam após autorização efetiva retornada pelo backend.
- Diagnóstico opcional somente leitura sem saída de credenciais.

## Arquivos de produção completos

- `backend/connect/seguranca.js`
- `backend/connect/acessosUsuarios.js` (novo)
- `backend/connect/servico.js`
- `backend/connect/rotas.js`
- `backend/scripts/preparar-connect.js`
- `backend/scripts/diagnosticar-connect-usuario.js` (novo)
- `frontend/integracoes/ui.js`
- `frontend/integracoes/index.html`
- `frontend/integracoes/admin.html`
- `frontend/integracoes/autorizar.html`

## Rotas

- GET `/api/admin/connect/empresas/:id/usuarios`
- PATCH `/api/admin/connect/empresas/:id/usuarios/:usuario`
- GET `/api/connect/status`: adiciona identificação segura do próprio usuário, escopos individuais e motivo do estado.

Rotas administrativas exigem a autenticação de Admin já existente. A empresa do usuário comum permanece derivada da sessão autenticada. Nenhuma confiança adicional em localStorage ou empresa enviada pelo cliente foi introduzida.

## Banco / implantação

A preparação é explícita e idempotente. Verifica as oito tabelas já existentes e cria a nona quando ausente. Sem DDL em requisições, migração destrutiva, atribuição automática ou modificação de dados de negócio. Backup antes da execução em produção. Nenhum banco real foi alterado durante este trabalho.

## Validação

Suíte local do Connect: 34 testes aprovados, 0 falhas. Ambientes SQLite isolados, três empresas fictícias, autenticação JWT independente, APIs HTTP, fluxo OAuth PKCE e cliente oficial do SDK MCP. Frontend exercitado em DOM simulado com chamadas às APIs reais de teste. Evidência completa em `evidencias-testes/connect-v4-34-testes.txt` no ZIP.

Seis testes novos cobrem:

1. Reprodução de Usuario + []: HTTP 200 e nenhum módulo; Admin salva concessão; Central habilita instruções; OAuth e consulta MCP retornam clientes da própria empresa. Escopo financeiro não concedido é bloqueado. Revogação impede uso do token existente. Grupo e permissões originais do ERP permanecem inalterados.
2. Três empresas: listagem de usuários vinculados, tentativa de conceder a usuário estrangeiro (404), adulteração de empresa no corpo (400), tentativa de autoautorização negada (401/403), concessão isolada à empresa selecionada.
3. Restrição explícita do ERP bloqueia concessão extra (403); mudanças de permissões e desativação da empresa afetam tokens emitidos.
4. Tabela individual ausente preserva acesso legítimo já reconhecido, não libera usuário legado e exige preparação para gravação (503). Falha de leitura no banco retorna 503 e não amplia acesso.
5. Preparação repetida preserva configurações, conexões e concessões, sem criar novas liberações.
6. Normalização de lista/JSON/mapa booleano e negação de formato inválido ou papel desconhecido.

Os 28 testes anteriores também passaram: SDK MCP com três empresas, leituras dos conjuntos disponíveis, IDOR nas conexões, PKCE, revogação, rotação de refresh token, expiração, schema, inicialização e fluxo do Admin.

## Limites

A conta real de Gustavo não foi inspecionada diretamente; seu grupo e as permissões persistidas ainda precisam ser conferidos no Admin ou no diagnóstico entregue. Não houve acesso ao Render/TiDB de produção nem teste de conexão nas contas reais de ChatGPT/Claude. SQLite e SQL gerado não equivalem a executar migração no TiDB. Não houve validação visual em navegador desktop/mobile nesta entrega; o frontend foi exercitado em DOM simulado. Os avisos não fatais de SQLite TEXT e depreciação do router aparecem no log e não impediram os testes.

A entrega corrige o fluxo de autorização do Connect; não representa uma nova auditoria completa de segurança de todos os módulos do ERP.
