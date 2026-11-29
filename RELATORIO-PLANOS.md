# Relatório técnico — Planos e Pacotes PetHub v1

## Inspeção e componentes reutilizados

O cadastro de Itens já suporta a classificação Plano e serviços, mas não havia tabelas de contratação/ciclos, reserva de franquia, consumo ou relatório de banho. Foram preservados o cadastro de serviços em Produto e os cadastros Empresa, Cliente, Pet, Profissional e Usuario.

A implementação usa a trava por empresa e as transações de `services/clientePortal/agenda.js`, a mesma agenda oficial, Venda e ContaReceber, os cálculos monetários existentes, a identidade da empresa para PDF, PDFKit/Sharp e o serviço de mídias privadas que já grava no R2. Não adiciona inteligência artificial nem depende de API de IA.

A cópia de trabalho não tinha repositório `.git`; foram mantidas cópias anteriores dos arquivos para comparação. Nenhum commit, branch remota ou deploy foi realizado.

## Funcionalidades implementadas

- Atendimento → Planos e Pacotes, com seis abas, filtros, indicadores, contratos, histórico, consumo e configurações.
- Planos personalizados com serviços do cadastro existente, quantidades, duração, preço normal calculado, preço contratado, validade, frequência, instruções e situação.
- Contratos por cliente/pet, com validação de propriedade, condições preservadas em snapshot e chave idempotente de criação.
- Calendários semanal, quinzenal, mensal, por intervalo, dias da semana, datas personalizadas ou sem recorrência. Prévia e validação repetida dentro da transação, respeitando capacidade, profissional, pet, saldo reservado e regras disponíveis do portal.
- Agendamentos oficiais com etiqueta Cliente de plano; vínculo de um agendamento manual a um contrato compatível; reagendamento individual e preservação do fluxo convencional.
- Reserva de franquia nos vínculos, baixa apenas após finalização, proteção contra saldo excedido, rollback e duplicação. Ocorrência futura não pode consumir antes da data real.
- Check-in opcional e rápido, complemento de informações sem trocar a hora de chegada, profissional validado, fotos privadas e checklist configurável.
- Check-out com confirmação dos serviços executados, observações e recomendações, saldo previsto na interface e geração de snapshot do relatório na mesma transação da baixa.
- PDF com identidade da empresa, foto do pet quando disponível, fotos de chegada/saída, horários de Brasília, itens executados, saldo do pacote e próximo atendimento. Sem logo própria, usa nome da empresa; não inventa condições clínicas não preenchidas.
- PDF gerado na visualização ou na preparação do envio. Arquivo de envio é persistido no serviço R2 privado. Uma falha nessa etapa é separada da transação de consumo.
- Uma venda por contratação e recebíveis parcelados existentes. Recebimentos parciais são idempotentes e sincronizam o saldo da venda. Consumo não cria nova receita; fluxo financeiro e caixa ajustam apenas receitas de pacotes para a data real do pagamento e evitam duplicar a venda com seu recebível.
- Renovação em novo contrato/ciclo, preservando saldo e dados históricos. Renovação futura mantém atendimentos válidos do ciclo anterior. Antecipação depende de confirmação explícita de encerramento, e ocorrências posteriores ao início do novo ciclo são canceladas no antigo.
- Estorno de consumo com permissão e justificativa, sem reembolso financeiro implícito. Cancelamento preserva os documentos financeiros para conciliação.
- Lembretes 7/5/3/2/1 dias antes, no vencimento, 1/3/7 dias após, saldo de um serviço e esgotamento, com horário Brasília, variáveis e deduplicação por ciclo/regra.
- Envio automático ou manual do relatório; histórico de tarefas, status e falhas. Preparo a cada minuto e envio pela fila existente, sem nova conexão.
- Histórico complementar nos perfis de cliente/pet; paginação do histórico de consumo e relatórios; campos novos na tela de permissões.
- Liberação comercial no Admin por empresa, usando o vínculo inequívoco Painel → Empresa do ERP pelo CNPJ. O módulo começa sem liberação.

## Segurança e transações

Todas as APIs privadas usam o middleware JWT existente e `req.user.empresaId`; o identificador enviado no body não define o proprietário. Cliente/pet, plano/serviço, profissional, agendamento, contrato, consumo, relatório, recebível e venda são revalidados na empresa correspondente.

As escritas usam a mesma serialização de empresa da agenda, com trava SQL em Empresa. Condições da contratação não dependem da versão futura do modelo. IDs UUID do módulo, chaves de operação e índices únicos evitam criação repetida, vínculo duplicado e dupla baixa por serviço/atendimento. IDs numéricos antigos acima de 10.000 são aceitos e foram testados.

Fotos precisam pertencer à empresa no serviço de mídia; PDFs são privados. Acesso de terceiros por alteração de ID foi testado nas APIs. A liberação comercial exige autenticação administrativa, não uma permissão de usuário da empresa.

As permissões novas são `atendimento.planos`, `atendimento.planos.gerenciar`, `atendimento.planos.estornar` e `atendimento.planos.configuracoes`, combinadas com as chaves legadas de agenda, contratos, vendas e caixa. O padrão legado de usuários sem lista de permissões é mantido para operação comum; estorno exige autorização específica ou perfil administrador/Acesso Total.

## WhatsApp: alteração autorizada e escopo

Somente `whatsappQueue.js` recebeu a adaptação expressamente autorizada: reconhece `contexto.pacoteSaida`, valida o dono/estado da tarefa e do contrato e cancela envios sem validade. Uma segunda checagem utiliza o callback de autorização já existente antes de `socket.sendMessage`. Mensagens novas do módulo recebem um ID estável por envio, reduzindo repetição em tentativas. O fluxo comum conserva a chamada de quatro argumentos.

`whatsappService.js`, biblioteca, sessão, conexão, autenticação, reconexão, limites, cron da fila e disparos dos demais módulos não foram alterados. A guarda foi testada com lembrete invalidado antes da chamada, invalidação durante a preparação e WhatsApp desconectado.

Entrega física de WhatsApp não tem garantia de exatamente uma vez em qualquer falha de rede. O ID estável e o registro de tarefa reduzem duplicidade; confirmação efetiva e comportamento após queda real devem ser verificados em homologação. Nenhum telefone real foi acionado neste trabalho.

## Banco e migração

O script `backend/scripts/preparar-planos-pacotes.js` diagnostica por padrão e aplica somente com `--aplicar`.

| Tabela nova | Finalidade |
|---|---|
| pacotes_config | Liberação, ativação e preferências por empresa |
| pacotes_plano | Modelos e composição dos planos |
| pacotes_contrato | Contratação, snapshot, ciclo anterior e documentos financeiros |
| pacotes_vinculo | Serviços reservados em agendamentos oficiais |
| pacotes_atendimento | Check-in, check-out e snapshot/arquivo do relatório |
| pacotes_consumo | Baixas, responsável, saldo e estorno |
| pacotes_evento | Auditoria de operações |
| pacotes_saida | Outbox de relatórios e lembretes |

São tabelas próprias com índices por empresa e unicidade para as operações relevantes. Não há alteração destrutiva nem mudança de colunas existentes. Quantidades de serviços são inteiras e dinheiro usa DECIMAL(12,2). Os vínculos são conferidos pelo backend nas transações; não foi feita uma alteração global de chaves estrangeiras do ERP.

A migração foi testada localmente como repetível, preservando cadastros e estrutura de Agendamento. Não foi executada no TiDB de produção. A preparação de segurança multiempresa anterior continua sendo pré-requisito do projeto e não é substituída por esta migração.

## Rotas novas

Prefixo autenticado `/api/planos-pacotes`:

| Método | Caminho | Operação |
|---|---|---|
| GET/PUT | /config | Preferências da empresa |
| GET | /busca/:tipo | Busca paginada de clientes, pets, serviços e profissionais |
| GET/POST | /planos | Modelos de planos |
| PUT | /planos/:id | Editar modelo |
| POST | /previa | Datas e conflitos |
| GET/POST | /contratos | Consultar/contratar |
| GET | /contratos/:id | Saldo, financeiro e histórico |
| POST | /contratos/:id/renovar | Novo ciclo |
| POST | /contratos/:id/receber | Confirmar recebimento |
| POST | /contratos/:id/cancelar | Cancelamento auditado |
| GET | /consumos | Histórico paginado |
| POST | /consumos/:id/estornar | Estorno autorizado |
| GET | /visao-geral | Indicadores |
| GET | /agendamentos/:id | Contrato, atendimento e contratos compatíveis |
| POST | /agendamentos/:id/vincular | Vínculo manual |
| POST | /agendamentos/:id/checkin | Chegada do pet |
| POST | /agendamentos/:id/checkout | Finalização transacional |
| GET | /relatorios | Histórico paginado |
| GET | /relatorios/:id/pdf | Visualizar/baixar PDF privado |
| POST | /relatorios/:id/enviar | Solicitar envio |
| POST | /fotos | Upload privado validado |
| GET | /envios | Status recentes das tarefas |

Admin: GET/PUT `/api/admin/planos-pacotes/empresas/:id`, onde `id` é o ID do cadastro administrativo; o ERP destinatário é resolvido no servidor.

## Testes

363 testes automatizados passaram, incluindo os 28 específicos do módulo e a regressão anterior de login, isolamento, itens, granel, caixa, contas a pagar, importação, portal do tutor, IA/WhatsApp, PDFs e agendamentos convencionais. Os logs estão no ZIP.

Os novos cenários cobrem criação/edição e snapshot, contratação com diferentes serviços, recorrência, conflitos, validade, reagendamento individual, cancelamento, checkout concorrente, rollback por excesso, IDs legados, profissional de outra empresa, check-in sem consumo e sem troca de horário original, estorno autorizado, renovação futura/antecipada, pagamentos parciais, idempotência, caixa/financeiro sem duplicidade, PDF real com/sem logo e com WebP, foto/relatório de outro tenant, fila e falhas de anexo, renovação invalidando lembretes, migração repetível, módulo não preparado sem bloquear o ERP e liberação administrativa legítima.

Os testes usaram HTTP real do projeto, Sequelize/SQLite isolado, três empresas fictícias, JWTs independentes, PDFKit, extração de texto do PDF e DOM/JSDOM consultando as APIs do laboratório. O serviço de objetos e o transporte WhatsApp foram adaptadores de teste; os testes não confirmam upload no R2 ou entrega física. A nova instanciação de serviço recuperou o histórico no banco do laboratório; não houve reinicialização do seu Render.

O executável interno do Chromium não estava disponível, impedindo inspeção visual renderizada. Há CSS responsivo e testes de interação DOM, mas a conferência em navegadores/dispositivos reais permanece pendente. Não foi realizado teste de carga, auditoria completa de todos os módulos nesta entrega nem validação das migrations em TiDB real.

## Limites operacionais e políticas

- Sem débito automático bancário, assinatura em gateway ou reembolso automático. Confirmar um pagamento registra uma informação confirmada pelo operador.
- Faltas/cancelamentos não descontam franquia. Não foi adicionada uma cobrança automática de não comparecimento.
- Modelos podem ser editados; condições vendidas permanecem no snapshot. Alteração de composição/preço do ciclo em operação é tratada por nova contratação/renovação, não por sobrescrita de histórico.
- A visão geral separa recebido de previsto e considera o filtro de período pelo início da contratação; não representa contabilidade por competência de cada banho.
- O relatório histórico preserva o que foi registrado. Estorno de consumo não prova que o serviço não aconteceu e não altera automaticamente uma cobrança financeira.
- Sem medição de carga em bases grandes; listas e indicadores podem exigir otimização adicional conforme o volume real. Buscas têm paginação, consumo usa páginas de 500 e relatórios de 100; envios recentes mostram até 100 tarefas.
- O processamento do módulo roda a cada minuto, respeitando depois o cron e as limitações da fila existente. Envio pode permanecer pendente quando desconectado.
- Os ajustes de leitura do financeiro aplicam-se somente a contratos registrados neste módulo. Critérios históricos de vendas convencionais foram preservados.
- A entrega está implementada e testada em laboratório. Publicação, backup, migração em homologação, validação visual e teste de envio real são necessários antes de liberar para empresas em operação.

O pacote contém 40 arquivos completos de código/HTML/CSS/testes: 15 arquivos existentes alterados, 23 novos e 2 dependências de testes. A inicialização do módulo é adiada até depois do bootstrap do servidor, para que o `sequelize.sync()` legado não crie suas tabelas antes da migração explícita.

Após a regressão de 363 testes, os 28 testes específicos também foram repetidos com sucesso após o ajuste final de preservação da pausa ao salvar configurações.

A lista completa de arquivos, hashes e verificações de sintaxe acompanha `ARQUIVOS.md`, `MANIFESTO.json` e `SINTAXE.json`.
