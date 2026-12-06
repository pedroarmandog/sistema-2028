# Nova contratação: coincidência de horário como aviso — v19

## Instalação

Substitua estes quatro arquivos completos nas mesmas pastas do projeto:

- `backend/planosPacotes/servico.js`
- `backend/planosPacotes/rotas.js`
- `frontend/components/planos-pacotes/gestor.js`
- `frontend/atendimento/planos-pacotes.html`

Publique backend e frontend juntos pelo seu processo habitual de commit/deploy. Depois abra Planos e Pacotes e pressione **Ctrl+F5**.

Não há migração de banco, nova dependência ou variável de ambiente. Não foi realizado deploy nem criada contratação real nesta entrega. Os arquivos completos partem da versão de trabalho desta conversa; compare antes de substituir se tiver modificado esses mesmos arquivos depois.

## Comportamento

Em **Nova contratação**, selecione as datas e horários e clique em **Conferir datas e disponibilidade**.

Quando o horário coincidir com um atendimento existente, a lista mostra um aviso por data, com a mensagem do conflito. Abaixo aparece:

> Aviso: já existem agendamentos nas datas e horários indicados. Você pode confirmar a contratação mesmo assim.

O botão **Confirmar contratação** permite concluir sem trocar os horários. O servidor também aceita essas coincidências: não é uma alteração apenas visual. A regra se aplica igualmente à renovação, que usa o mesmo fluxo de contratação.

Nesta contratação, coincidência de pet, profissional ou capacidade gera aviso e não bloqueio, conforme solicitado. A mensagem informa que existem agendamentos; não afirma que todo atendimento coincidente é um plano. Os avisos encontrados no momento da confirmação ficam registrados no JSON do contrato, em `dados.avisosAgendamento`, sem mudança de tabela.

A prévia mantém `disponivel: false` quando há coincidências para informar a ocupação real e passa a retornar `podeConfirmar: true` quando são apenas avisos. Erros operacionais, saldo insuficiente, ocorrências fora da validade, dados inválidos e restrições explícitas de dias/expediente/bloqueios continuam sendo validados. Na edição de um atendimento já existente, a função original de conflitos permanece inalterada.

Agendar não consome serviços. Contratos, vínculos, cobrança e chave de idempotência continuam seguindo o fluxo original. Se outro agendamento ocupar o horário depois da prévia, a confirmação reconsulta e registra o aviso sem impedir a contratação.

## Verificação

**80 testes passaram**, abrangendo planos e pacotes, integração com a agenda e a correção anterior de reagendamento do PetHub Cliente. A sintaxe dos três arquivos JavaScript de produção foi verificada.

Foram atualizados os testes que antes exigiam rejeitar a contratação por coincidência. Também há testes para:

- exibição do aviso no modal e confirmação real pela interface em JSDOM;
- criação de quatro vínculos com horários coincidentes;
- ausência de consumo antecipado;
- coincidência que surge depois de conferir a prévia;
- repetição simultânea da mesma confirmação sem duplicar contrato ou cobrança;
- manutenção de validade, saldo, isolamento por empresa e demais regras existentes.

Três arquivos de testes completos estão incluídos, com instalação opcional na pasta `tests/planos-pacotes/`.

Comando utilizado:

```sh
node --test tests/planos-pacotes/*.test.cjs tests/agenda-automacoes-v15/*.test.cjs tests/reagendamento-v18/*.test.cjs
```

Os testes de interface usam DOM simulado e API local de teste; não houve validação visual em produção nem alteração de agenda de cliente real.
