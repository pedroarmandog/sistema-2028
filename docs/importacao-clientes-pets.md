# Importar clientes com seus pets

Em **Clientes → Importar Clientes e Pets**, envie CSV, XLS ou XLSX. A prévia permite conferir os dados do tutor e do pet antes de confirmar a importação em lotes.

Use **uma linha por pet** e repita os dados do tutor. CPF, CNPJ, e-mail ou a combinação de nome e telefone identificam o tutor dentro da empresa. Apenas o nome não mescla cadastros. Para identificar um cliente existente pelo código do PetHub, use `codigoComercial`.

O botão **Baixar Modelo CSV** inclui os campos do tutor e os campos do pet. Há um exemplo fictício com dois pets do mesmo tutor em [modelos/clientes-com-pets.csv](modelos/clientes-com-pets.csv).

## Campos do pet

| Coluna | Conteúdo |
| --- | --- |
| `pet_nome` | Nome do pet; obrigatório quando qualquer campo do pet estiver preenchido |
| `pet_especie` | Espécie |
| `pet_raca` | Raça |
| `pet_genero` ou `pet_sexo` | Macho/Fêmea; aceita também M/F |
| `pet_data_nascimento` | Data civil, como `15/02/2021` ou `2021-02-15` |
| `pet_porte` | Pequeno, Médio, Grande ou Gigante; aceita P/M/G |
| `pet_pelagem`, `pet_cor` | Pelagem e cor |
| `pet_chip` | Microchip |
| `pet_pedigree_rg` | Pedigree/RG |
| `pet_alimentacao` | Alimentação |
| `pet_tags` | Tags separadas por vírgula ou no formato já utilizado pelo cadastro |
| `pet_alergias` | Alergias cadastradas no pet |
| `pet_observacao` ou `pet_observacoes` | Observações |
| `pet_ativo` | Sim/Não ou Ativo/Inativo |
| `pet_foto_url` | URL HTTPS da foto ou caminho já existente em `/uploads/`; não envia arquivos nem baixa imagens no servidor |
| `pet_peso` | Peso em kg, com até três casas decimais |
| `pet_idade_informada` ou `pet_idade` | Idade informada quando não há nascimento conhecido |
| `pet_codigo_legado` | Código do animal no sistema de origem |
| `pet_origem_importacao` | Origem desse código; padrão `legado` |

Campos do pet inteiramente vazios importam apenas o cliente. Informações como vacinas, exames, contratos e histórico de peso são registros próprios e não são criados a partir dos campos cadastrais. O peso cadastral importado não altera o histórico local do gráfico do perfil.

## Cadastros existentes

- **Vincular pet e preservar cadastros:** opção padrão quando o tutor já existe. Cria o pet novo vinculado a esse tutor; mantém os dados de pets já identificados.
- **Atualizar tutor e pet:** altera somente os campos preenchidos na planilha. Campos opcionais vazios não apagam os anteriores.
- **Ignorar linha:** não importa o tutor nem o pet daquela linha.

O microchip/código legado identifica pets existentes; um nome único dentro do mesmo tutor também evita recriar o animal. Se houver vários pets com o mesmo nome, informe microchip/código para identificar qual cadastro atualizar. Identificadores conflitantes e animais pertencentes a outro tutor são rejeitados para revisão, sem transferência automática.

A reimportação da mesma linha não duplica o cadastro. Cliente, pet, marcas de importação e checkpoint são gravados na mesma transação. Falha de persistência reverte o lote em andamento e permite retomá-lo sem repetir os lotes já confirmados.

O acompanhamento informa quantos clientes e pets foram criados/atualizados; o relatório CSV inclui os IDs do cliente e do pet por linha. A importação continua limitada à empresa autenticada e usa as permissões existentes de Clientes e Pets. Não adiciona permissões de Clínica.

## Aplicação e validação

A alteração não acrescenta tabelas ou colunas. Usa a estrutura da importação em lotes e do cadastro de pets já existente. Publique o backend e frontend da mesma revisão; a página de clientes já contém uma nova versão do script para evitar cache antigo.

```sh
node --test tests/importacao-conjunta/*.test.cjs
```

11 testes passaram: persistência dos campos, múltiplos pets por tutor em vários lotes, reimportação, atualização sem apagar vazios, linhas sem pet, isolamento entre empresas, rejeição de troca de tutor, rollback, retomada por outra instância, API HTTP com XLSX, permissões, prévia e confirmação na interface JSDOM, além dos fluxos de clientes sem pet e produtos.

A suíte antiga `tests/importacao-api-produtos.test.cjs tests/importacao-botao.test.cjs` continua com 4 falhas que também foram reproduzidas no commit-base `9f9301a777c2a8144253e220ce284f698f20af90`, antes desta alteração: expectativas antigas de centro de resultado/restauração e respostas simuladas sem o método `text()` utilizado pelo importador atual. Esses testes não foram alterados para esconder as falhas.

Não houve acesso a dados de produção, publicação ou migração durante a implementação. A interface foi verificada em JSDOM; ainda cabe conferir visualmente a página no navegador após publicar.
