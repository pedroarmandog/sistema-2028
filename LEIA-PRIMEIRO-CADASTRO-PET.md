# PetHub — Correção do cadastro de pets / lista de clientes

## Causa confirmada no log do Render

`Cannot find module '../services/codigosComerciais/servico'` em `clienteController.js`, dentro de `getAllClientes`.

A listagem de tutores carregava obrigatoriamente um módulo de códigos comerciais que não foi publicado junto com o controller. Por isso GET `/api/clientes` retornava 500 antes de preencher o cadastro de pets. Esse erro específico não é provocado pelo cadastro dos tutores ou dos pets nem por uma coluna do banco.

## Como publicar

1. Faça uma cópia dos arquivos atuais que serão substituídos.
2. Extraia o ZIP e copie a pasta `backend` para a raiz do projeto, onde fica o `package.json`. Mescle as pastas e substitua os arquivos correspondentes; não apague sua pasta backend inteira.
3. Publique o commit e faça o deploy no Render.
4. Reabra o cadastro de pets e atualize com Ctrl + F5.

São arquivos completos. Não há instalador para Windows, comando de aplicação de patch, alteração no package.json ou migration necessária para corrigir esse erro.

A pasta `tests` contém regressões opcionais para manter no repositório. Não precisa executar testes no banco de produção.

## Conteúdo da correção

- Restaura os arquivos existentes do serviço de códigos comerciais e suas dependências internas que faltaram no deploy.
- A listagem básica de clientes não depende mais desse módulo opcional, mesmo sem pesquisa.
- Pesquisas de clientes e pets mantêm a consulta por nome/campos normais se o módulo estiver ausente, antigo ou sem tabelas auxiliares.
- Quando a numeração comercial já está instalada e preparada, continua sendo utilizada. A entrega não ativa uma migração de códigos, não renumera IDs e não modifica relacionamentos.
- Autenticação, empresa autenticada e vínculo do tutor continuam obrigatórios no backend.

Nenhum arquivo de frontend, app.js, models/index.js, conexão WhatsApp ou configuração do banco é substituído.

## Conferência após o deploy

No cadastro de pets, GET `/api/clientes` deve retornar HTTP 200. A lista de tutores deve preencher e o novo pet deve ficar vinculado ao tutor da própria empresa.

Caso apareça uma nova exceção diferente da confirmada, o diagnóstico opcional abaixo apenas consulta o fluxo, sem retornar dados de clientes e sem criar registros:

```sh
node backend/scripts/diagnosticar-cadastro-pet.js
```

## Sobre o outro erro do console

O log também confirmou `[E-commerce] 503 Execute a migração do E-commerce antes de utilizar o módulo.` Isso é uma preparação pendente do e-commerce e é separado do erro de clientes. Esta correção não executa nem substitui a migração do e-commerce.

## Testes

375 testes automatizados aprovados, zero falhas. Os testes incluem a ausência exata do arquivo (`MODULE_NOT_FOUND`), cadastro e releitura de pets em três empresas com tokens independentes e bloqueio de vínculos entre empresas.

Não foi realizado deploy nem acesso ao banco de produção. Consulte o relatório para as evidências e os limites da validação.
