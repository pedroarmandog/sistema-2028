# PetHub — Correção e auditoria multiempresa v1

O ZIP contém arquivos completos para copiar para a pasta principal do projeto, onde está o package.json. Não há aplicador de Windows nem arquivos de patch.

## Antes de publicar

1. Faça backup do projeto, do banco TiDB e dos arquivos JSON do serviço atualmente rodando (`backend/data`). Preserve os uploads legados que ainda não foram migrados ao R2. O snapshot lógico do migrador não substitui um backup restaurável do banco.
2. Use uma cópia de homologação com banco separado. O pacote parte da cópia do sistema disponível nesta conversa, incluindo o E-commerce v1. Consulte `ARQUIVOS.md` e `MANIFESTO.json` antes de sobrescrever arquivos que você tenha alterado depois.
3. Extraia o ZIP. Copie **o conteúdo de `backend`, `frontend` e `tests`** para as pastas equivalentes do projeto, permitindo substituir os arquivos listados. Não apague diretórios. Os documentos da raiz são instruções, não arquivos de execução.
4. Preserve `package.json`, `package-lock.json`, `.env`, variáveis do Render, biblioteca e arquivos de sessão do WhatsApp. Eles não estão no pacote. Nenhuma nova dependência de produção foi adicionada.
5. Confirme que `JWT_USER_SECRET` (ERP) e `JWT_SECRET` (Admin) já estão configurados. Mantenha os segredos atuais; não os substitua por exemplos. Tokens de ID sem assinatura deixam de funcionar: usuários antigos que dependiam desse fallback precisam fazer login novamente.

## Migração necessária no banco

**Copiar arquivos não cria as novas colunas do banco.** Este pacote corrige dados multiempresa e precisa desta preparação, executada no ambiente de homologação e depois no ambiente de publicação com o banco correto configurado. Não é um aplicador de Windows.

Diagnóstico sem alterar registros ou schema:

```bash
node backend/scripts/preparar-seguranca-multiempresa.js
```

Após validar o backup e os resultados na homologação, executar na etapa de pre-deploy do Render:

```bash
node backend/scripts/preparar-seguranca-multiempresa.js --aplicar
```

Preserve os comandos de pre-deploy que você já utiliza; acrescente esse comando com `&&`. Não substitua as migrações dos outros módulos. O comando precisa concluir com sucesso antes de liberar a versão nova. Evite alterações de cadastros durante essa janela, pois a versão antiga ainda pode gravar registros sem dono enquanto a migração acontece.

O script pode ser repetido. Não usa `sync({force:true})`, não derruba tabelas e não apaga registros. DDL no MySQL/TiDB não é uma transação única: se houver erro, resolva a causa e repita antes da publicação. Não use `AUTO_SYNC=1`/alteração geral do schema para substituir esta migração.

### Cadastros antigos

Grupos e outros cadastros globais sem proprietário comprovado deixam de ser retornados pelas APIs das empresas. Não foram excluídos. Uma cópia lógica fica em `seguranca_legados`, sem endpoint público. Acesso a essa tabela deve ficar restrito ao operador do banco.

Nomes de grupos já presentes nos próprios clientes são recuperados para a empresa desses clientes, sem copiar descrições ou cores globais de autoria desconhecida. Centros já vinculados aos produtos são recuperados exclusivamente para a empresa do produto. Centros mostrados apenas como exemplos fixos no HTML não são dados do banco e não são importados como se tivessem dono.

Se houver um cadastro antigo sem vínculo verificável, revise sua autoria no backup. Para modelos suportados, um mapa manual revisado pode ser fornecido com `--mapa caminho.json`; o formato é uma lista de objetos com `modelo`, `id` e `empresa_id`. Não utilize esse recurso para adivinhar o proprietário. Os nomes de modelos permitidos estão no relatório. O mapa não pode transferir um registro já pertencente a outra empresa. Não publique mapas contendo dados reais no Git.

Preferências antigas globais de impressora/etiqueta e customizações de catálogos JSON não são atribuídas a uma empresa por suposição. Reconfigure as preferências por empresa e recadastre centros/customizações cuja autoria tenha sido confirmada. Vínculos existentes dos produtos são preservados.

## Validação após publicação

- Entre com empresas distintas e confira grupos, contagens, clientes, pets, itens e centros.
- Crie/edite um centro em homologação e reabra o campo Centro de Resultado: a lista é consultada novamente. Inativos não aparecem em novas escolhas, mas vínculos antigos não são apagados.
- Confira login ERP/Admin e atualização do App do Gestor. Dados privados não ficam disponíveis offline pelo cache antigo.
- Confira caixa, recebíveis, exportações, compras e preferências de impressão.
- Faça um envio de teste autorizado do WhatsApp e confira lembretes da própria empresa em homologação. Não foi realizado envio real neste trabalho.
- Em frontend hospedado separadamente do Express, a injeção de `empresa-contexto.js` pelo backend não alcança o HTML estático: integre esse script antes dos demais scripts de negócio e mantenha a configuração da API/cookies conforme seu domínio. A autorização de dados continua no backend.

O banco de produção e a publicação no Render **não foram modificados neste trabalho**. Leia o relatório para limites dos testes e pendências antes de liberar a versão.
