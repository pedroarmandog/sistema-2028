# PetHub — Calendário dos planos e busca de nomes

## Onde configurar

Atendimento → Planos e Pacotes → Planos contratados → Nova contratação (ou Gerenciar → Renovar).

Escolha o cliente, o pet e o plano. Em **Frequência de agendamento**, defina a regra de dias e o **Horário**.

O plano cadastrado em Meus planos define os serviços, o preço e a validade. A agenda é escolhida na contratação de cada pet.

| Opção | Como usar |
| --- | --- |
| Semanal | Escolha o dia da semana, a primeira data possível e o horário. Exemplo: toda sexta às 10h. |
| Quinzenal | Escolha o dia da semana e o horário. O intervalo será de 14 dias. |
| Mensal → Dia do mês | Informe o número do dia. Para o dia 31, meses menores usam o último dia do mês. |
| Mensal → Semana e dia da semana | Escolha primeira, segunda, terceira, quarta ou última semana, e o dia. Exemplo: primeira sexta-feira de cada mês. |
| Diário | Um atendimento por dia, inclusive sábado e domingo, no horário informado. |
| Dias da semana | Marque vários dias. Exemplo: terça e sexta às 14h. |
| A cada N dias | Informe o intervalo em dias e o horário. |
| Datas personalizadas | Clique no calendário para marcar as datas. Clique novamente ou use o × para remover. A quantidade é calculada automaticamente. |

Para vir em **todas as sextas**, use Semanal. Para vir em **uma sexta específica de cada mês**, use Mensal → Semana e dia da semana.

O horário é comum às ocorrências da contratação. O calendário permite navegar entre meses. Datas fora da validade ficam bloqueadas.

Depois clique em **Conferir datas e disponibilidade**, confira todas as datas/horários gerados e só então confirme. Alterar cliente, pet, regra, datas ou horário exige nova prévia. A validação também acontece no backend, no momento da confirmação.

A quantidade precisa caber no saldo do serviço e na validade do contrato. Por exemplo, quatro ocorrências mensais não cabem em uma validade de apenas 30 dias. O sistema não aumenta a validade ou o saldo automaticamente.

## Busca de nomes

A busca do módulo agora trata maiúsculas/minúsculas, acentos, cedilha, hífens e espaços como variações da mesma pesquisa. Exemplos: `joao goncalves`, `JOÃO GONÇALVES` e `joao-goncalves` encontram o mesmo nome correspondente. Os dados cadastrados não são renomeados.

A lista continua aparecendo enquanto você digita. Selecione o resultado para vincular o cliente e o pet corretamente. A busca do pet continua restrita ao tutor escolhido e à empresa autenticada.

## Como atualizar

1. Faça uma cópia dos arquivos atuais que serão substituídos.
2. Extraia o ZIP e copie as pastas **backend** e **frontend** para a raiz do projeto, onde está o package.json. Mescle as pastas, substituindo os arquivos correspondentes; não apague suas pastas inteiras.
3. Publique o backend no Render e o frontend na hospedagem já utilizada. Os dois precisam estar atualizados para as novas opções funcionarem.
4. Reabra a página com Ctrl + F5.

Arquivos completos, sem instalador Windows, sem nova dependência npm e sem migration. A entrega pressupõe Planos e Pacotes já instalado e inclui novamente a correção anterior de compatibilidade da coluna estoqueProcessado na contratação.

A pasta `tests` é opcional e contém os novos testes para manter no repositório. Não execute testes no banco de produção.

## Validação

385 testes aprovados na execução final da regressão. Sete testes novos exercitam as regras, busca normalizada, seleção de datas, contratação pela interface e proteção contra resposta atrasada da prévia. Não foi feito deploy nem acesso ao banco de produção.

A interação da interface foi testada com JSDOM e HTTP real de teste; a conferência visual em navegador/dispositivos reais continua pendente. Detalhes em RELATORIO-CALENDARIO.md.
