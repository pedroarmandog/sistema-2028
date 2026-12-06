# PetHub — Cuidados e relatório de atendimento — v20

## Instalação

Copie as pastas `backend/` e `frontend/` do ZIP para a raiz do projeto, preservando todos os caminhos e substituindo os arquivos correspondentes. Inclua a pasta **`backend/planosPacotes/fontes/` inteira**, com as duas fontes e suas licenças.

Os arquivos são completos e partem da versão de trabalho desta conversa, incluindo os ajustes anteriores. Este pacote é incremental sobre o projeto existente; não é uma cópia de todo o ERP. Compare antes de substituir se tiver alterações próprias posteriores nesses mesmos arquivos.

Publique backend e frontend juntos pelo processo habitual de commit/deploy. Após a publicação, abra o PetHub com **Ctrl+F5**.

**Não foi realizado deploy nem alterado atendimento real.** Não há migração de banco, nova variável de ambiente ou nova dependência de produção. O PDF continua usando PDFKit e Sharp já existentes; o servidor não precisa de Chrome/Puppeteer. As fontes Open Sans foram incluídas com a licença Apache 2.0.

## Melhorias implementadas

### Modal de cuidados

- Largura máxima de 1.320 px, limitada pela tela.
- Avaliação e switches organizados em quatro colunas no desktop, duas em tablets e uma em celulares.
- Observações e ocorrências lado a lado; profissional e fotos agrupados.
- Cabeçalho e ações de finalização com posicionamento fixo durante a rolagem do modal.
- Espaçamentos mais compactos e uma única área de rolagem do formulário.
- Check-in já registrado recolhido em um painel expansível para consulta ou complementação, sem criar etapas obrigatórias.
- Todos os campos anteriores preservados, incluindo recomendações, informações do tutor, cuidados especiais, pertences, serviços executados e seleção múltipla para vincular um plano.
- Uso das variáveis de cores já personalizadas no sistema.

### Coluna lateral

O componente **Cuidados e relatório** passa para `.sidebar-right`, imediatamente antes de **Profissional Responsável** e depois do financeiro. Não há cópia adicional no fim do conteúdo principal.

As ações reutilizam os modais existentes. **Visualizar relatório** aparece quando existe registro finalizado ou histórico estornado com relatório. Depois da finalização pelo modal, o componente atualiza a disponibilidade dessa ação.

### Relatório HTML como padrão

O botão de visualização agora abre o HTML no modal, em um iframe estático com sandbox, sem visualizador de PDF. A função pública `PacotesAtendimento.pdf()` foi mantida como alias por compatibilidade com os chamadores antigos, mas passa a abrir HTML.

A barra de ações oferece:

- Baixar HTML.
- Exportar PDF.
- Enviar pelo WhatsApp, usando a fila e a confirmação existentes.

O documento contém identidade da empresa, identificação do pet e tutor, horários disponíveis, serviços executados e cuidados marcados, avaliação, observações, informações do check-in e check-out, galeria e resumo do pacote quando aplicável.

O HTML incorpora CSS, fontes, logotipo próprio e fotografias normalizadas. Não inclui tokens, scripts ou referências privadas de fotos. A cópia exportada não depende de autenticação nem de recursos remotos. As configurações existentes de exibição de fotos são respeitadas. Quando uma imagem antiga não está disponível ou não pode ser autorizada, ela é omitida; não é substituída por fotografia genérica.

### PDF com o novo desenho

O PDF usa o mesmo modelo de dados e a mesma organização visual do HTML: cabeçalho da empresa, identificação do pet, cartões de horários, serviços e cuidados, avaliação, pacote, galeria e agradecimento. A renderização usa PDFKit, sem iniciar navegador no Render.

- A4, com quebras controladas.
- Títulos mantidos junto ao conteúdo da seção.
- Imagens em pares, com legenda e proporção preservada.
- Fontes incorporadas para preservar a tipografia e os caracteres acentuados.
- Notas longas paginadas sem perder o texto final.

O PDF antigo armazenado não é usado como visualização padrão. A exportação gera o desenho atual a partir do resumo histórico. A preparação de anexo para WhatsApp pode atualizar a referência do PDF e adicionar a marca `relatorio.documentoVersao = 20` ao JSON existente. Isso não é uma nova baixa, uma cobrança nem uma alteração do saldo histórico.

## Dados e histórico

O relatório usa o snapshot salvo na conclusão. O saldo apresentado é o saldo após a baixa daquele atendimento, mesmo que outros banhos tenham sido realizados ou o consumo tenha sido estornado posteriormente.

Novas finalizações também registram no snapshot o número do agendamento, endereço disponível, foto do pet e os horários de início/pronto já registrados. O estado **Pronto** passa a registrar `prontoEm` no JSON operacional de check-in já existente. Para atendimentos antigos sem esse horário, ele é omitido. Nenhum horário ou agendamento futuro é inventado.

Em atendimento avulso, a seção de plano não aparece. Em registros históricos estornados, o documento identifica essa situação e preserva os dados da conclusão.

Visualizar ou exportar não chama check-out, estorno, cobrança ou envio automático. O botão original de **Desfazer Checkout** da página principal não foi movido nem teve seu procedimento financeiro alterado. A regressão inclui o fluxo existente de estorno autorizado do consumo; não houve validação desse botão original em navegador real nesta entrega.

## Segurança

As rotas mantêm autenticação e permissões do módulo. O atendimento é carregado pela empresa autenticada. Logo, fotos, pet e tutor usam o mesmo escopo de empresa. As imagens são rasterizadas via Sharp e incorporadas ao documento, sem downloads arbitrários de URLs externas.

Os textos do HTML são escapados. O documento possui CSP restritiva e nenhum script. A visualização embutida também usa sandbox sem `allow-scripts`.

Nova rota:

`GET /api/planos-pacotes/relatorios/:id/html`

O parâmetro `?download=1` permite resposta como anexo. A rota de PDF e a rota de envio existentes são preservadas.

## Arquivos de produção

Backend:

- `backend/planosPacotes/relatorio.js` — modelo compartilhado, HTML seguro e carregamento das imagens/identidade.
- `backend/planosPacotes/pdf.js` — novo desenho do PDF e compatibilidade com o anexo existente.
- `backend/planosPacotes/servico.js` — metadados adicionais no snapshot da conclusão.
- `backend/planosPacotes/rotas.js` — rota autenticada de HTML.
- `backend/services/agendaOperacao.js` — horário real de pronto no registro operacional.
- `backend/planosPacotes/fontes/` — duas fontes e documentos de licença.

Frontend:

- `frontend/components/planos-pacotes/atendimento.js` — organização do modal e visualizador HTML/downloads.
- `frontend/components/planos-pacotes/integracoes.js` — componente compacto na coluna direita.
- `frontend/components/planos-pacotes/estilos.css` — distribuição, medidas e responsividade.
- `frontend/components/feature-flags.js` — atualização da versão do carregador.
- `frontend/atendimento/planos-pacotes.html` e `frontend/painel-admin/admin-dashboard.html` — atualização das versões de CSS/componentes usados.

Os três arquivos em `tests/cuidados-v20/` são opcionais para instalação e destinados à verificação em ambiente de desenvolvimento.

## Resultados dos testes

**201 casos na execução final: 200 passaram, 0 falharam e 1 foi ignorado.**

A regressão abrange planos/pacotes, atendimento e agenda, relacionamento/Marketing, reagendamento do PetHub Cliente, isolamento multiempresa, permissões, MCP, perfil e autenticação.

Os testes novos verificam:

- Check-in e check-out completos pela interface em DOM simulado e API local.
- Checklist, observações, upload e preservação de fotos.
- Reposicionamento do componente lateral, sem duplicação.
- HTML como visualização padrão, sandbox e ações disponíveis.
- Avulso sem plano/baixa e plano com baixa única.
- Múltiplos serviços, com e sem fotos.
- Logo própria, cor personalizada e fotos antigas do pet em base64.
- Isolamento do atendimento, fotos e identidade entre empresas.
- Escapamento de textos potencialmente maliciosos.
- HTML autocontido, sem referências privadas ou credenciais.
- PDF real, imagens incorporadas, texto extraído e notas extensas.
- Preservação do saldo da conclusão após novas utilizações ou estorno.
- Ausência de novas baixas, cobranças e mensagens ao repetir a exportação.

O PDF A4 foi renderizado localmente e inspecionado nas duas páginas de um exemplo de teste, com fontes incorporadas e sem título de seção isolado no fim da página.

### Limitação importante: validação visual pendente

**Não foi possível executar a conferência visual do modal em 1920×1080, 1366×768, tablet e celular, nem a abertura offline em um navegador real.** O executável de navegador disponível no ambiente estava incompleto e a tentativa de obter o navegador de teste foi bloqueada. A prévia alternativa no navegador conectado também não foi permitida. Não foram alteradas as proteções do navegador para contornar isso.

Por isso, o teste real de Chromium foi ignorado, e não contado como aprovado. CSS responsivo, estrutura e interação foram verificados por código/DOM simulado; isso não substitui a conferência visual nas quatro resoluções.

O teste completo está incluído em `tests/cuidados-v20/browser.test.cjs`. Em ambiente de desenvolvimento com Playwright e Chromium funcionais, execute:

```sh
PETHUB_CHROMIUM=/caminho/para/chromium node --test tests/cuidados-v20/browser.test.cjs
```

Esse teste cobre também o download e a abertura offline do HTML. Não instale um navegador no servidor Render para gerar relatórios; ele é necessário somente para essa validação de desenvolvimento.

Comando da regressão final:

```sh
node --test tests/cuidados-v20/*.test.cjs tests/planos-pacotes/*.test.cjs tests/agenda-automacoes-v15/*.test.cjs tests/reagendamento-v18/*.test.cjs tests/relacionamento/*.test.cjs tests/multiempresa/*.test.cjs tests/connect/*.test.cjs tests/perfil-dashboard/*.test.cjs tests/autenticacao/*.test.cjs
```

Todos os dados e arquivos de imagem usados nos testes são de teste. Não houve criação de registros em produção, acesso a conversas de WhatsApp ou disparo real de mensagens.
