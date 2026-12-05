# Correção de contraproposta do PetHub Cliente — v18

## Instalação

Substitua os quatro arquivos completos, mantendo as pastas:

- `backend/services/clientePortal/agenda.js`
- `backend/services/clientePortal/pedidos.js`
- `frontend/components/cliente-portal-alertas-core.js`
- `frontend/components/cliente-portal-widget.js`

Faça o commit/deploy habitual e, após concluir, atualize o PetHub com **Ctrl+F5**. Publique backend e frontend juntos. Esta entrega não foi publicada em produção.

Não há migração de banco, dependência nova ou variável de ambiente. Os dados adicionais da contraproposta usam o campo JSON já existente. Os arquivos partem da cópia de trabalho desta conversa e preservam as correções anteriores; caso tenha alterações posteriores nos mesmos arquivos, compare antes de substituir.

## Causa e ajuste

A frase informada — **“Este horário não está disponível. Escolha outra opção.”** — era produzida pela validação de dias da semana, expediente, feriados, antecedência ou horizonte do agendamento público, também aplicada à contraproposta enviada pela equipe. A mesma regra era reaplicada quando o tutor aceitava.

Agora a contraproposta autenticada da equipe usa uma política própria: pode sugerir uma data futura fora das regras públicas de expediente, dias, feriados, antecedência e horizonte. O limite agregado de pets do agendamento público não impede essa negociação, permitindo pets diferentes simultâneos.

Continuam preservados: portal ativo, serviço disponível, profissionais válidos da empresa, bloqueios explícitos, conflito do mesmo pet e conflito de profissional designado. Dois atendimentos que disputem o mesmo profissional ainda exigem outro horário ou profissional. Não é necessário aumentar a capacidade pública para usar a contraproposta.

A origem da proposta é registrada exclusivamente no servidor. O tutor não pode enviar essa autorização pelo corpo da requisição. No aceite, o servidor usa a política da proposta persistida e verifica novamente os conflitos reais. Somente após o aceite do tutor é criado o agendamento oficial. Propostas antigas sem essa marca mantêm as verificações anteriores; reenvie a contraproposta pela equipe para aplicar a nova política.

## Recuperação do popup

- Consulta a versão atual antes de abrir a decisão.
- Datas passadas deixam os campos de nova data e horário vazios, exigindo uma escolha.
- Preserva a versão vista ao abrir o formulário, sem aceitar silenciosamente alterações de outro acesso.
- Após 409, atualiza a solicitação, mantém a nova data, horário e observação digitados, e exige novo clique para reenviar.
- Se outra pessoa já encerrou a solicitação, bloqueia o reenvio daquele formulário.
- Nenhum POST é repetido automaticamente. A fila continua dependente de confirmação efetiva do servidor.

## Validação

**58 testes selecionados passaram:** 53 de portal, backend, HTTP e novos casos de reagendamento; mais 5 do controlador de alertas. Incluem caso expirado com versão antiga, proposta fora do expediente em domingo, pets diferentes simultâneos, aceite do tutor, conflito do mesmo pet, bloqueios, rejeição de ação indevida pelo tutor e interação do popup em DOM simulado.

Comandos:

```sh
node --test tests/reagendamento-v18/*.test.cjs tests/portal-alertas-backend.test.js tests/portal-alertas-http.test.js tests/cliente-portal.test.js tests/cliente-portal-http.test.js
node --test --test-name-pattern='controller|falha de decisão|snapshot antigo|mudança de usuário|resposta de mutação' tests/portal-alertas-front.test.js
```

Os dois testes novos estão incluídos em `tests/reagendamento-v18/`. Sintaxe dos quatro arquivos de produção verificada.

A execução integral do arquivo antigo de testes de áudio apresentou três falhas, reproduzidas também com o controlador anterior à correção. Não alterei o áudio para contornar esses testes; não são regressões introduzidas neste pacote. A validação do popup usa JSDOM, sem alteração de agendamento real ou envio real de notificações.

## Outros logs informados

`ERR_NAME_NOT_RESOLVED` e erros QUIC são falhas de transporte/DNS, diferentes do 409 de regra de negócio. Este pacote não afirma corrigir a conexão de rede. Se persistirem, o popup pode não conseguir consultar ou gravar informações e deve aguardar a recuperação da conexão.

O aviso de script bloqueado em `about:srcdoc` é de um documento em iframe com sandbox. Ele não identifica a causa do 409 recebido pela API. Não foi adicionada permissão `allow-scripts` ao iframe.

## Conferência após deploy

1. Abra uma solicitação pendente e clique em **Reagendar**.
2. Escolha nova data/horário futuros e envie a contraproposta.
3. Confira se aparece no PetHub Cliente para aceite.
4. Confirme que o horário oficial só foi criado depois do aceite do tutor.
5. Se ocorrer novo 409, leia a mensagem da própria janela. Bloqueios explícitos ou conflito de pet/profissional continuam sendo motivos válidos.
