# PetHub Clínica 2.0 — v21

Implementação incremental sobre a cópia de trabalho desta conversa, com os ajustes anteriores até v20 preservados. Este pacote contém arquivos completos alterados/adicionados, testes e evidências; não é uma cópia de todo o ERP. Nenhum deploy, envio real de mensagem ou alteração no banco de produção foi executado.

## Preparação e instalação

1. Faça backup verificável do código em produção, banco e objetos do armazenamento permanente. Guarde as configurações atuais de mensagens e profissionais. Compare os arquivos compartilhados do pacote com eventuais alterações próprias posteriores à cópia fornecida.
2. Copie as pastas `backend/`, `frontend/`, `migration/` e, se desejar executar as verificações, `tests/` para a raiz do projeto, preservando caminhos. Não apague os arquivos que não constam no pacote. Os arquivos compartilhados têm a implementação anterior mais as integrações clínicas; não substitua uma versão mais recente sem revisar o diff.
3. Preserve `backend/services/clienteComunicacao.js` da produção. Você confirmou que ele existe, mas ele não consta nesta cópia. A integração mantém exatamente o contrato já usado pelo WhatsApp: `verificar(empresaId, telefone)` → `{ permitido: boolean }`. Não foi criado substituto permissivo. Não copie um arquivo vazio por cima dele.
4. Confira o armazenamento `MEDIA_S3_*` já utilizado pelos anexos do ERP. Os arquivos clínicos são privados e persistentes. Inclua as fontes e licenças em `backend/planosPacotes/fontes/`. Não dependem de Chrome.
5. Em homologação, veja o plano da migração, sem aplicar DDL:

   ```bash
   node backend/scripts/preparar-clinica2.js
   ```

6. Aplique explicitamente as tabelas novas, depois de conferir backup e conexão do ambiente:

   ```bash
   node backend/scripts/preparar-clinica2.js --aplicar
   ```

7. Para incluir os registros anteriores na linha do tempo unificada, execute a indexação opcional:

   ```bash
   node backend/scripts/preparar-clinica2.js --aplicar --indexar
   ```

   A indexação pode ser repetida. Ela acrescenta metadados aos registros existentes; não reescreve o conteúdo de `Agendamento.prontuario` ou `Agendamento.servicos`. Registros anteriores indexados passam a ser consultados como histórico: correções são feitas por retificação. A data usada no índice é a data já existente na agenda; a data original apresentada no conteúdo é preservada. Campos sem informação não são preenchidos com dados fictícios.

8. Reinicie a API pelo processo habitual e atualize a página com Ctrl+F5. Abra `/clinica/index.html`.
9. Como gestor, entre em **Clínica → Configurações**, vincule o usuário ao profissional oficial, confira CRMV, UF e situação ativa, e conceda as permissões da equipe. Ser administrador não substitui o vínculo veterinário para emitir receitas ou finalizar registros clínicos.
10. Configure as mensagens individualmente. As novas automações começam desativadas; o processamento clínico da empresa também precisa ser habilitado explicitamente. Não há disparo em massa na migração.

Não execute `sync({force:true})`, `sync({alter:true})`, recriação de tabelas ou remoção de prontuários para instalar este pacote.

## Uso principal

- **Clínica → Visão geral:** indicadores e agenda oficial, período e profissional, acessos a atendimentos, exames, prevenção e retornos.
- **Clínica → Prontuários:** busca por paciente, responsável, telefone ou código, filtros, paginação, histórico e exportação. Microchip é pesquisado somente se o model existente possuir o campo.
- **Perfil do pet:** os dados e recursos anteriores permanecem; foram acrescentados resumo clínico e acessos a prontuário e exames. O perfil clínico reúne os mesmos registros da central.
- **Agendamento → Clínica:** acesso ao editor estruturado sem remover os ícones/formulários anteriores.
- **Novo atendimento:** pode partir de um paciente sem agendamento; cria o vínculo na agenda oficial. Não cria outra agenda.
- **Editor:** anamnese, exame físico, diagnóstico, conduta, prescrições, exames, vacinação, evolução, anexos e retorno. Rascunho com gravação automática, controle de versão e proteção contra conflito. Finalização clínica não realiza checkout nem cria venda.
- **Prescrições/documentos:** revisão profissional obrigatória, PDF arquivado com snapshot e hash, visualização/download/impressão. Produtos prescritos não viram vendas. Medicamentos sinalizados como controlados não usam o receituário comum.
- **Exames:** solicitação, recebimento de arquivo/texto e revisão são eventos distintos. Recepção autorizada pode receber; a avaliação é privativa do veterinário habilitado. Os anexos originais só chegam ao tutor quando essa liberação é marcada e o documento é disponibilizado.
- **Prevenção:** aplicações reais, lote, datas e próxima aplicação; baixa opcional pelo motor de estoque existente; estorno com motivo e rastreabilidade. Protocolos têm etapas planejadas e vínculo às aplicações efetivas.
- **Retornos:** recomendação e agendamento usam a agenda oficial, com chave de repetição. Finalização clínica ou conclusão/cancelamento do agendamento vinculado atualiza o retorno.
- **Itens:** produtos e serviços podem ser adicionados à comanda existente. O lançamento não cria venda ou baixa de estoque antecipada. Para cobrar uma aplicação com insumo já baixado, use o serviço correspondente.
- **PetHub Cliente:** apenas os documentos/registros explicitamente disponibilizados; vacinas clínicas liberadas aparecem também na carteira atual. Arquivos privados exigem pertencimento ao tutor e à empresa.

## Validação e limites de homologação

- Verificação final: **265 testes; 264 aprovados; 0 falhas; 1 ignorado por ausência de navegador**. Evidência completa em `VALIDACAO-v21.txt` dentro do ZIP.
- Foram exercitados serviços reais, rotas HTTP, banco SQLite de teste e interface em JSDOM. Isso não representa validação visual em Chrome/Safari nem confirmação em TiDB/Render/S3/WhatsApp de produção.
- É necessário homologar responsividade em desktop, notebook, tablet e celular. O ambiente não dispõe do executável de navegador necessário; nenhuma captura visual fictícia foi produzida.
- O arquivo de autorização de comunicação existente em produção deve ser mantido e homologado. Os testes usam uma implementação injetada para respostas permitido/negado e comprovam que sua ausência não libera mensagens.
- PDFs são documentos para conferência e assinatura do profissional. Não foi implementada assinatura eletrônica certificada, notificação especial para controlados ou integração externa com laboratórios.
- Pesos antigos guardados exclusivamente no navegador continuam no perfil original; não são importados automaticamente para uma empresa. Novas medições clínicas são persistidas no prontuário. Não há migração automática daquele cache local.
- Os cadastros clínicos complementares de modelos, medicamentos e periodicidades não substituem os cadastros oficiais nem seus saldos. Os catálogos anteriores permanecem acessíveis; a referência global é somente leitura.
- O aviso clínico de exame depende da disponibilização de documento de um exame revisado. Não envia o resultado sensível dentro do texto padrão do WhatsApp.
- As listagens operacionais são paginadas ou limitadas. A central mostra até 100 atendimentos por consulta; o aplicativo apresenta os documentos/registros recentes. A exportação clínica tem teto de 10 mil registros para limitar memória. A carteira PDF informa os campos históricos ausentes.
- Favoritos de prescrições, modelos estruturados completos de prescrição, importação assistida de pesos locais e uma central avançada de tarefas clínicas não foram acrescentados nesta entrega. Os modelos de texto/anamnese, documentos e os fluxos operacionais descritos acima estão implementados. Não considerar o conjunto integral de critérios visuais do prompt homologado antes da revisão em navegador real.

## Rollback que preserva dados

Desative o processamento das automações clínicas e o menu pela configuração da empresa. Reponha os arquivos compartilhados do backup de código, após avaliar os dados novos e interromper somente as rotinas clínicas. Preserve as sete tabelas clínicas novas e os arquivos privados. Os prontuários continuam na fonte oficial; não remova as entradas novas do JSON e não restaure um backup antigo do banco sobre atendimentos posteriores.

A migração recusa um `down` destrutivo. Em caso de incidente, restauração de banco exige um plano específico, conferência dos atendimentos posteriores e uso do backup verificado; não existe remoção automática dos registros clínicos.
