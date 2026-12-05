# PetHub — Modal WhatsApp e verificação de reconexão v12

## O que foi corrigido

O erro informado corresponde à função avisarWhatsApp: ela escreve em wppErroConexao, mas o HTML carregado não contém esse elemento. A execução para antes de iniciar a conexão.

A entrega inclui o elemento no modal e torna o script tolerante a sua ausência, criando o aviso quando necessário. Outros elementos opcionais de conexão também são verificados. Mensagens são escritas com textContent, sem interpretar HTML recebido.

O botão usa /api/marketing/whatsapp/conectar. Ele não chama resetar, não limpa a autenticação salva e não inicia solicitações simultâneas. Falhas ficam visíveis no modal e liberam o botão. A versão do script foi alterada no HTML para evitar reutilizar marketing.js antigo do cache.

Foram preservadas as funções de Marketing da versão que corresponde ao erro informado, inclusive a configuração de mensagens imediatas e recorrentes. A mudança principal está no bloco de apresentação/conexão do WhatsApp.

## Como aplicar

1. Faça backup dos arquivos atuais.
2. Copie frontend/marketing.js e frontend/marketing.html para os mesmos caminhos do projeto e publique normalmente.
3. Atualize Marketing com Ctrl+F5. O HTML deverá carregar marketing.js?v=20261205-whatsapp12.
4. Clique em Iniciar Conexão. Não utilize reset de sessão nem apague credenciais para corrigir esse erro de interface.

**Não exige migração de banco nem troca de biblioteca.** O script de diagnóstico é opcional. Não foi realizado deploy no Render nem teste com o WhatsApp real.

## A reconexão após commit/reinício continua implementada?

Sim, no código analisado. Verifiquei os pontos existentes:

- backend/app.js inicia whatsappService.iniciarMonitor após a inicialização do servidor.
- O monitor chama a recuperação de sessões persistidas na primeira execução e volta a verificar aproximadamente a cada vinte segundos.
- whatsappAuthStore salva credenciais e chaves cifradas no banco, com indicação de restauração e posse temporária por processo.
- No encerramento normal, o tratamento SIGTERM/SIGINT chama suspender para persistir e liberar a posse, preservando a sessão.
- No reinício abrupto, o processo novo aguarda a posse antiga expirar — por padrão, noventa segundos — e tenta assumir a sessão. Não deve gerar outro QR enquanto as credenciais salvas forem válidas.
- Uma desconexão manual ou revogação do vínculo continua sendo respeitada: não é uma autorização para reconectar indefinidamente um aparelho que foi removido.

**Não reescrevi esse mecanismo e não substituí whatsappService.js ou whatsappAuthStore.js.** Foram testados reinício normal, reinício abrupto, liberação/expiração de posse, ausência de sockets duplicados, preservação das credenciais e desconexão manual.

A recuperação depende das credenciais existirem e serem legíveis com a mesma chave de criptografia. Preserve WHATSAPP_AUTH_KEY. A implementação também aceita FISCAL_ENCRYPTION_KEY como fallback quando a primeira não estiver configurada. Não troque nem gere uma chave nova para tentar recuperar um vínculo existente. Se o WhatsApp invalidar o aparelho ou a chave original tiver sido perdida, não é possível prometer recuperação sem novo pareamento.

## Diagnóstico opcional no Render

Copie também backend/scripts/diagnosticar-whatsapp-restauracao.js e execute, na raiz do projeto:

```bash
node backend/scripts/diagnosticar-whatsapp-restauracao.js
```

O script somente lê o estado persistido. Não abre conexão WhatsApp, não cria QR, não apaga sessões, não altera o banco e não envia mensagens. Não imprime chaves, credenciais, números ou conteúdo de mensagens.

Interpretação:

- restauracao_habilitada=true, credenciais_legiveis=true e pareada=true: o vínculo está apto à tentativa automática; espera_posse_segundos informa a espera restante da posse anterior.
- WA_AUTH_CONFIG: a chave não está configurada no formato esperado; confira a configuração anterior sem compartilhar seu valor.
- credenciais_legiveis=false: a credencial não pôde ser decifrada com a chave atual. Confirme a mesma chave da versão anterior.
- restauracao_habilitada=false: o vínculo não está marcado para retomada automática; uma desconexão manual ou pausa de proteção deve ser respeitada.
- WA_AUTH_SCHEMA: as tabelas não puderam ser consultadas. Confira o banco e a instalação existente de persistência; este diagnóstico não cria tabelas.
- total=0: não há vínculo salvo para recuperar nesse banco.

A inspeção do ambiente publicado ainda depende da execução desse comando no seu Render. A verificação realizada aqui é do código e de cenários locais controlados.

## Validação

58 testes de regressão passaram, sem falhas. Eles incluem modal com HTML antigo, ausência de elementos, clique simultâneo, falha HTTP, estado reconectando, retomada de sessão após reinícios, protocolo, instâncias, disparador, integração da IA, fila, recorrência e push da correção anterior.

O conjunto específico v12 tem nove testes aprovados. O teste de persistência usa SQLite isolado com credenciais cifradas e sockets simulados, sem produção. Os testes do diagnóstico comprovam que a chave compatível permite verificar o estado e a chave incompatível não apaga os dados nem expõe segredos.

Para repetir, com as dependências de teste existentes instaladas, na raiz:

```bash
node --test --test-concurrency=1 tests/correcoes-v12/*.test.cjs
```

Os logs ficam em validacao/ no ZIP. Os dois arquivos de teste são opcionais para deploy e usam os helpers de teste existentes.
