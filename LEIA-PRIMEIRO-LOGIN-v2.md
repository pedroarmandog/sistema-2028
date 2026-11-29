# PetHub — Login e Dashboard v2

Arquivos completos para copiar no projeto. Não há aplicador de Windows.
Este pacote reúne os arquivos da correção de login v1 e os complementos de perfil, preferências e periódicos. Complementa a entrega de Segurança Multiempresa anterior; não desfaz seus filtros nem substitui o projeto inteiro.

## Aplicar

1. Faça backup do projeto. Extraia o ZIP e mescle as pastas `backend`, `frontend` e `tests` com as equivalentes na raiz do projeto (onde fica `package.json`). Substitua somente os arquivos presentes; não apague pastas.
2. Preserve dependências, variáveis JWT, conexão WhatsApp, comandos de build e pre-deploy existentes. Não há nova biblioteca de produção nem migration nova neste pacote.
3. Envie os arquivos ao GitHub e faça deploy no Render. Depois atualize as abas antigas com Ctrl+Shift+R; feche e reabra o App do Gestor.
4. Confira o próprio perfil, `/api/usuarios/preferencias/eventos` (200 com conexão de eventos aberta é normal) e o card de periódicos.

A configuração de cookie do v1 permanece: para o host do Render, `COOKIE_DOMAIN` deve ficar ausente, nunca `.onrender.com`. Não troque os segredos JWT durante esta aplicação.

## O erro de periódicos ainda precisa ser confirmado no Render

A lista de Network enviada informa apenas HTTP 500 e duração. Ela não contém a exceção SQL ou o corpo da resposta. Não foi possível confirmar a causa exata em produção.

Após publicar os arquivos, execute no Shell do Render, na raiz do projeto:

```bash
node backend/scripts/diagnosticar-periodicos.js
```

Esse comando executa as consultas reais com LIMIT 0, sem retornar cadastros e sem alterar dados. Serve para detectar problemas de schema/associações/conexão; não verifica conteúdo de registros, autenticação HTTP ou disponibilidade completa do serviço. Envie a saída se houver erro. `OK` confirma somente essas consultas limitadas.

Se a API responder `MULTIEMPRESA_SCHEMA_PENDING`, existe uma coluna de empresa ausente. O pacote não remove o isolamento para contornar isso. Utilize o diagnóstico da migração de segurança entregue anteriormente:

```bash
node backend/scripts/preparar-seguranca-multiempresa.js
```

Somente após conferir o diagnóstico, fazer backup do banco e validar em homologação, aplique a migração existente, se estiver pendente:

```bash
node backend/scripts/preparar-seguranca-multiempresa.js --aplicar
```

A migração anterior deve estar disponível no projeto. Não foi incluída outra cópia nesta entrega. Registros antigos sem proprietário comprovado permanecem isolados; a migração não atribui esses registros aleatoriamente a empresas.

O 503 citado sem URL ainda não foi diagnosticado. Ele pode pertencer a outro módulo; a correção não presume sua origem.

## Testes

332 testes de laboratório passaram. Os novos testes podem ser executados no ambiente de desenvolvimento com as dependências de testes disponíveis:

```bash
node --test tests/perfil-dashboard/*.test.cjs
```

Nenhuma alteração ou teste invasivo foi realizado na produção. Leia o relatório para distinguir correções comprovadas de verificações ainda pendentes.
