# PetHub — Planos e Pacotes v1

## Entrega

Arquivos completos para copiar no projeto. Não há aplicador de Windows. O pacote complementa a versão atual desta conversa, incluindo as correções de login, financeiro e segurança multiempresa. Não restaure pacotes antigos por cima desta entrega.

O novo acesso é **Atendimento → Planos e Pacotes**. No Admin, as tabelas de empresas ganham a coluna **Planos e Pacotes**, com a liberação comercial por empresa. A liberação não altera o plano comercial de cobrança do PetHub nem cobra automaticamente valores das empresas.

## Publicar

1. Faça backup do projeto e do banco. Valide primeiro em homologação com uma empresa de testes. A entrega inclui arquivos centrais completos; preserve eventuais alterações próprias que tenham ocorrido fora desta cópia do projeto.
2. Extraia o ZIP e mescle as pastas `backend`, `frontend` e `tests` com as equivalentes na raiz do projeto, onde está `package.json`. Substitua somente os arquivos presentes. Não exclua diretórios.
3. Envie ao GitHub e faça o deploy no Render. Preserve as variáveis JWT/DB/MEDIA_S3, as dependências e os comandos atuais de build e pre-deploy. O pacote não substitui `.env`, `package.json` ou `package-lock.json`.
4. No Shell do Render, na raiz do projeto, confira as tabelas:

```bash
node backend/scripts/preparar-planos-pacotes.js
```

5. Após o backup e a validação em homologação, prepare o módulo:

```bash
node backend/scripts/preparar-planos-pacotes.js --aplicar
```

Esse comando cria oito tabelas próprias. Não modifica colunas das tabelas existentes. Sem preparação, somente as APIs novas ficam indisponíveis; não é necessário remover proteções do ERP para fazê-las carregar.

6. Atualize as abas antigas com Ctrl+Shift+R. No Admin, vá à lista de empresas, clique em **Planos e Pacotes** na empresa escolhida, marque **Módulo liberado** e salve. O vínculo com a empresa do ERP é conferido pelo CNPJ; um vínculo ausente ou ambíguo é bloqueado.
7. Entre na empresa e acesse **Atendimento → Planos e Pacotes**. Cadastre um plano, personalize Configurações e faça uma contratação de testes.

Não é necessário executar nada no Windows além de copiar os arquivos para o projeto. Não há nova biblioteca de produção nesta entrega: utiliza Express, Sequelize, PDFKit, Sharp, o armazenamento e a conexão WhatsApp existentes.

## Primeiro teste sugerido

1. Use serviços existentes em Itens, do tipo Serviço. Crie um plano com quatro banhos, validade e preço escolhidos por você.
2. Contrate para um cliente e um pet cadastrados. Defina o início, a situação financeira e a frequência semanal. Confira a prévia das datas antes de confirmar.
3. Na agenda, abra o atendimento e use **Check-in, check-out e relatório**. O check-in não desconta saldo.
4. Finalize somente uma ocorrência da data real do atendimento e confirme os serviços executados. Uma ocorrência futura precisa ser reagendada para a data real antes da finalização.
5. Confira saldo, histórico, venda e recebíveis. O consumo não cria outra venda. Serviços adicionais podem continuar sendo cobrados pelo fluxo convencional.
6. Abra o PDF, confira logo/nome da empresa, pet, horários, checklist e saldo. Campos vazios não produzem afirmações sobre saúde ou ausência de ocorrências.
7. Confirme um envio manual para um número de teste autorizado. A preparação é processada pelo módulo aproximadamente a cada minuto; a entrega usa a fila WhatsApp existente e seus intervalos/limites atuais. Não é promessa de envio instantâneo.
8. Teste recebimento parcial, estorno com justificativa e renovação. Na renovação futura, o ciclo anterior pode terminar seus atendimentos válidos. Renovar antecipadamente exige confirmar o encerramento do ciclo anterior.

## Operação e configurações

- As seis abas são Visão geral, Meus planos, Planos contratados, Renovações, Histórico de consumo e Configurações.
- A nova coluna no Admin controla liberação comercial; o gestor pode pausar o módulo em Configurações.
- Configure checklists, mensagens, agradecimento, fotos, cor do relatório, capacidade, duração padrão, dias de lembrete e horário de Brasília.
- O modo de relatório é manual por padrão. Ative o envio automático somente após conferir o modelo e o destinatário em homologação.
- Fotos e PDFs de envio utilizam o armazenamento privado existente em Cloudflare R2, através de `MEDIA_S3_*`. Falha no armazenamento ou WhatsApp não desfaz uma baixa já confirmada.
- Recebimentos de parcelas são confirmados individualmente. Renovar não marca o novo ciclo como pago por conta própria.
- Cancelar um contrato cancela seus atendimentos não finalizados e lembretes pendentes. Pagamentos anteriores permanecem para conciliação, sem devolução financeira automática.
- Estornar consumo devolve o saldo e preserva histórico/justificativa. Não reabre automaticamente o atendimento nem efetua reembolso financeiro.
- Não comparecimento/cancelamento não consomem serviços. Não há regra automática de cobrança de faltas.
- O cadastro de clientes e pets passa a mostrar histórico de planos e acesso aos relatórios quando o módulo está liberado e ativo.
- Campos de permissão novos aparecem em Configurações → Permissões. Estornos exigem perfil autorizado ou permissão específica; não são liberados automaticamente para um funcionário sem essa autorização.

## Preservação do WhatsApp

Não foi alterado `whatsappService.js`, nem sua biblioteca, sessão, autenticação, reconexão ou restauração. Foi aplicada a checagem isolada em `whatsappQueue.js` expressamente autorizada nesta conversa. Ela age somente em mensagens identificadas como provenientes do módulo. A autorização é reavaliada antes da chamada e antes do envio físico, usando o callback já disponível na conexão existente. As mensagens dos demais módulos conservam a chamada de quatro argumentos e o fluxo anterior.

## Testes e limite da entrega

363 testes automatizados passaram no laboratório; o log acompanha o ZIP. Foram usados banco isolado, três empresas fictícias, tokens independentes, APIs reais do projeto, PDF real e testes de DOM da interface. O Chromium disponível neste ambiente não iniciou por ausência do executável interno; não foi possível executar inspeção visual renderizada em desktop/mobile. CSS responsivo e interação DOM foram verificados, mas a conferência visual em dispositivos reais continua necessária.

Não fiz deploy, migração em TiDB de produção, upload no seu bucket R2 nem envio por sua sessão real do WhatsApp. Não use a aprovação dos testes locais como confirmação dessas operações externas. O relatório técnico discrimina evidências e limitações.
