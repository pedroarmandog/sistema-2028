# Relatório técnico — QR do WhatsApp / erro 405

## Evidência e diagnóstico

O log fornecido contém `conexão encerrada; código 405; pareada=false`, seguido de reconexões com backoff. A conexão falha antes de concluir o pareamento. O frontend permanece aguardando QR e acaba exibindo expiração.

No arquivo disponível, a abertura não fornecia `version` ao Baileys e usava `Browsers.macOS('Desktop')`. O código também tratava 405 como falha genérica, repetia a mesma configuração e, após tentativas sem pareamento, removia a autenticação e classificava o caso como QR expirado.

A hipótese principal é incompatibilidade da revisão Web ou identificação do cliente na abertura da conexão. Há relatos semelhantes e APIs para consultar a revisão Web no projeto upstream. O código 405 sozinho NÃO comprova qual detalhe o servidor externo recusou; a hipótese precisa ser confirmada após a publicação. O trecho não contém a revisão nem a versão npm instalada na produção. Não foi confirmado o recurso que retornou 404 no navegador.

Referências consultadas:
- https://github.com/WhiskeySockets/Baileys/issues/2731
- https://github.com/WhiskeySockets/Baileys/blob/master/src/Utils/generics.ts

## Arquivos

- `backend/services/whatsappService.js`: único arquivo de execução modificado.
- `tests/whatsapp-protocolo.test.cjs`: novos testes automatizados.

## Implementação

- Consulta `fetchLatestWaWebVersion` exportada pelo Baileys instalado, com fallback para `fetchLatestBaileysVersion` quando disponível.
- Aceita somente revisões numéricas válidas, sem erro e confirmadas pelo helper. Não fixa números de versão no código.
- Limite de 8 segundos por fonte, cache em memória de 6 horas, coalescimento de chamadas concorrentes e cooldown de revalidação. Falhas de consulta usam a última revisão válida ou o padrão da biblioteca se nenhuma revisão foi obtida.
- Identificação de navegador Web `Browsers.macOS('Chrome')` em vez de Desktop.
- No primeiro 405, revalida o protocolo e tenta novamente com a mesma autenticação/chaves. Se repetir, pausa e preserva o vínculo em vez de apagá-lo e reportar expiração do QR.
- Registra apenas revisão/fonte/código; não acrescenta logs com QR, tokens ou credenciais.
- Metadados públicos da revisão são compartilhados no serviço; sockets, autenticações e QR continuam separados por empresa/instância.

Não foram alterados rotas, autenticação do ERP, fila de mensagens, guarda dos Planos, permissões, banco, dependências ou layout. Permanecem os mecanismos existentes de sessão, recuperação e armazenamento. Este pacote não substitui `package.json`/lock nem instala outra versão do Baileys.

## Testes e resultados

- Dois testes focados executados contra a cópia anterior falharam: ausência de revisão explícita e ausência de pausa com preservação após 405 repetido. Isso reproduz os defeitos locais tratados; não simula a infraestrutura real do WhatsApp.
- 12/12 testes novos passaram: revisão/navegador Web; revalidação 405 com mesma autenticação; 405 repetido pareado e não pareado; isolamento entre 3 empresas; desconexão durante consulta; restart 515; eventos atrasados; conexão idempotente; fallback; timeout; resultados inválidos; cache e cooldown.
- 68/68 testes existentes passaram: instâncias Baileys, disparador, ponte IA e suíte Planos/Pacotes. Incluem persistência cifrada por instância em SQLite, validação de autorização dos endpoints de instâncias/SSE, fila e checagem de Planos antes de envio.
- `node --check backend/services/whatsappService.js`: passou.
- Total: 80 testes locais aprovados. Não foram enviadas mensagens a clientes reais, alteradas sessões no Render ou executadas migrações em produção.

Comandos executados a partir da raiz do projeto:

```bash
node --test tests/whatsapp-protocolo.test.cjs
node --test --test-concurrency=2 tests/instancias-baileys.test.js tests/instancias-disparador.test.js tests/pethub-ia-whatsapp.test.cjs tests/planos-pacotes/*.test.cjs
node --check backend/services/whatsappService.js
```

## Produção, impacto e limites

A publicação reinicia o processo; o retorno das conexões depende da infraestrutura e do mecanismo de recuperação já instalado. Não há migration. Dependências de versão continuam sendo as do projeto publicado. Se o helper não existir na versão instalada, a conexão continua usando o padrão dessa biblioteca e o log informa `padrao-biblioteca`.

Não houve acesso autenticado ao Render, ao banco real, aos endpoints privados ou a um celular para parear. A consulta da revisão Web pelo helper e sua aceitação pelo servidor externo precisam ser verificadas no Render. Uma revisão atual também pode exigir atualização futura da própria biblioteca; esse caso não é resolvido apagando credenciais.

O pacote contém o arquivo completo baseado na cópia disponível. A base já referencia `whatsappAuthStore`, `whatsappDiagnostico`, consentimento e mídia; esses módulos existentes não são substituídos neste pacote. O manifesto local disponível diverge do deploy quanto às dependências de WhatsApp, por isso ele foi preservado e os testes do serviço usam dependências/eventos externos controlados. Não houve teste de carregamento de toda a aplicação com o manifesto local nem validação de todas as dependências do deploy.

Não se afirma que a causa externa foi definitivamente eliminada ou que há garantia de 24h de conexão. A evidência de sucesso final será QR exibido e evento real `open`/`pronto para envio` após o deploy.

SHA256 do arquivo de execução entregue: `f4f27a9249be43af619902d34285a1046236344edec9780c6558e532c2433a72`
