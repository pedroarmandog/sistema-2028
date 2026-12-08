# PetHub — Documentos fiscais da entrada de mercadoria — v30

Implementação preparada em 08/12/2026 sobre o commit f4dd78474e7b6d85e609d05b867e342c5de5cb6c do sistema-2028. Este pacote é uma sobreposição dos arquivos alterados, não um projeto completo. Não foi publicado nem instalado em produção.

## Aplicação

1. Faça backup do banco e do código atuais. Compare o patch se houve alterações posteriores nessa base.
2. Copie as pastas backend, frontend, tests e os dois arquivos package*.json para a raiz do projeto, preservando seus demais arquivos.
3. Na raiz, instale as dependências pelo procedimento habitual do projeto (`npm install` ou `npm ci`). O SAX já constava do lockfile como dependência transitiva e passou a ser direto. PDFKit e xml2js já existiam.
4. Com as variáveis de banco habituais disponíveis, execute:

```bash
node backend/scripts/preparar-documentos-entrada.js
```

O script cria somente `entrada_documentos_fiscais` se necessário. Não executa sync global, alter, force, exclusão ou recálculo de registros. O usuário SQL precisa poder criar essa tabela; ela também é preparada automaticamente no primeiro uso. Usa a mesma conexão Sequelize/TiDB da aplicação. Não exige disco persistente no Render.

5. Faça o deploy pelo procedimento habitual e atualize a tela para obter os scripts com a versão nova.
6. Em homologação, importe um XML real, relacione os produtos e confira os documentos. Permita pop-ups quando o navegador solicitar. Verifique visualização, download do PDF e impressão; repita após reiniciar o serviço. Confira também uma entrada antiga de cada empresa.

Para voltar ao código anterior, restaure os arquivos anteriores. Preserve a tabela de documentos para não perder os XMLs já armazenados. Não use scripts de limpeza do banco.

## O que mudou

- XML original salvo em LONGBLOB no TiDB, com SHA-256 e vínculo composto empresa/entrada. A importação usa bytes em base64 e mantém BOM, codificação, assinatura, protocolo e demais conteúdo, sem remontar XML.
- Rascunho e XML são salvos na mesma transação. Falha ao salvar o XML desfaz também a criação da entrada e do fornecedor. Importação inicia pendente, sem movimentar estoque.
- A identificação usa o ID da entrada. A chave fiscal evita duplicação dentro da empresa; o mesmo número isolado deixou de ser critério de duplicidade.
- Mapeamento dos produtos atualiza o rascunho que já foi criado. Fornecedor é reaproveitado por CNPJ, inclusive quando o cadastro usa pontuação, sempre na empresa autenticada.
- DANFE e Download XML respeitam seleção única e disponibilidade do documento. Mudanças de seleção invalidam respostas antigas. Carregamento impede cliques duplicados.
- DANFE abre uma aba durante o clique, antes da requisição autenticada, e depois navega para o PDF em Blob. Se o navegador bloquear, há uma orientação explícita. Nenhum código pode impedir políticas do navegador de bloquearem pop-ups.
- Espelho permanece no HTML e com seu handler, oculto por atributo e CSS. O handler de Excluir não foi alterado.
- Vincular XML original aparece somente para uma entrada antiga com chave fiscal válida e sem original disponível. Confere chave, número, série e total. Apenas salva o documento; não recria entrada, produtos, contas ou estoque. Um arquivo diferente não sobrescreve um original existente.

## Diagnóstico anterior

O download do XML apenas mostrava um alerta. A importação da tela extraía campos e criava um rascunho no modelo Sequelize `Entrada`, mas não conservava o arquivo original. O gerador antigo recebia dados resumidos da entrada e produzia um relatório simplificado com identidade comercial; não era uma representação fiscal baseada no XML original. Além disso, o carregamento do roteador apontava para a pasta compilada `dist`, ausente nesta base, e os botões permaneciam desabilitados sem atualização pela seleção.

Há uma estrutura Prisma antiga com `xmlContent`, mas sem autoria multiempresa suficiente para associar automaticamente documentos à listagem atual. Não foi feita migração dessa tabela global, busca por fornecedor/número, nem tentativa de adivinhar a empresa proprietária.

## Banco e recuperação das notas antigas

Tabela nova e complementar `entrada_documentos_fiscais`:

| Campo | Finalidade |
|---|---|
| empresa_id + entrada_id | Chave primária composta; dono autenticado e entrada |
| chave | Chave de acesso fiscal |
| sha256 | Integridade dos bytes originais |
| original | LONGBLOB; conteúdo integral |
| createdAt / updatedAt | Auditoria do armazenamento |

As consultas primeiro encontram a entrada da empresa autenticada, depois o documento dessa mesma empresa e entrada. Não há diretório público de XMLs. O download e a geração são consultas: não alteram a situação da entrada, custo, estoque ou contas.

Para notas antigas, também são examinadas possíveis colunas `xmlContent`, `xmlOriginal`, `xml_content` e `xml_original` na própria linha da entrada da mesma empresa. Esse caminho não grava nem modifica o lançamento. Não houve acesso ao banco de produção ou a backups do Render nesta tarefa; portanto, não é possível afirmar que todas as notas antigas tenham cópia recuperável. Um XML que não existe não pode ser recuperado a partir da lista de produtos.

Quando falta o documento, a interface informa: “O XML original desta nota fiscal não está disponível. Não foi possível gerar o DANFE ou realizar o download.” Entradas manuais sem chave fiscal não recebem um XML inventado.

## Rotas

Todas exigem autenticação, empresa válida e a permissão já existente `compras.entrada`, seguindo a regra de compatibilidade dos usuários legados do sistema.

| Método | Caminho | Resultado |
|---|---|---|
| POST | /api/entrada/import-xml | Persiste original e rascunho; reutiliza entrada da mesma chave |
| GET | /api/entrada/:id/documento | Disponibilidade e mensagem para os botões |
| GET | /api/entrada/:id/xml | Bytes originais, application/xml, attachment NFe-{chave}.xml |
| GET | /api/entrada/:id/danfe | application/pdf, inline DANFE-{chave}.pdf |
| PUT | /api/entrada/:id/xml | Vincula novamente original fiscal compatível |
| POST | /api/entrada/generate-danfe | Rejeita JSON resumido como fonte de DANFE |

O fluxo de criação/edição de rascunho em `/api/entrada/manual` foi reaproveitado; não há uma segunda implementação de estoque ou financeiro.

## Geração do PDF e alcance

Usa **PDFKit** existente no projeto, com adaptador fiscal local em `backend/services/entradaFiscal/danfe.js`. Não usa Puppeteer, navegador externo, serviço pago ou consulta obrigatória à SEFAZ. O XML é analisado com xml2js após validação SAX.

O adaptador gera A4, retrato/paisagem, emitente, destinatário, natureza, número/série, chave e CODE-128C, protocolo, totais, tributos, transportador, produtos, NCM, CST/CSOSN, CFOP, quantidades/valores, dados adicionais e páginas numeradas. Valores vêm do XML e permanecem independentes de mudanças no cadastro dos produtos. Textos de produtos e informações adicionais são paginados; o cabeçalho se repete nas continuações.

Escopo explícito: **NF-e modelo 55, versões 3.10 e 4.00, impressão retrato/paisagem e emissão normal ou SVC (tpEmis 1, 6, 7)**. Outras modalidades podem conservar e baixar o XML validado, mas não recebem um DANFE deste adaptador. Não cobre NFC-e, NFS-e, FS-DA/EPEC ou todos os formatos especiais de documento fiscal.

Homologação recebe aviso SEM VALOR FISCAL. Sem protocolo de autorização 100/150 incluído no XML, o PDF informa falta de protocolo válido. O sistema não verifica assinatura criptográfica, não executa validação XSD completa, não consulta cancelamentos/eventos nem certifica autorização atual na SEFAZ. O teste usa documentos fictícios estruturais, com assinatura explicitamente simulada; eles não são NF-es reais autorizadas. Este adaptador não foi certificado por autoridade fiscal nem verificado com todos os XMLs existentes em produção.

Referência técnica para revisão fiscal e eventual evolução: Manual de Orientação do Contribuinte e especificações DANFE, no portal oficial da NF-e: https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=ndIjl+iEFdE%3D . A adoção do PDFKit não substitui a necessidade de conferir formatos e atualizações fiscais aplicáveis aos XMLs efetivamente usados.

## Segurança

- Filtros empresa + ID em todas as leituras/escritas; empresa vem da autenticação, não do corpo enviado pelo cliente.
- Testes por API com duas empresas, IDs alterados e permissões insuficientes.
- Limite de 5 MB de XML, base64 canônico, estrutura única, limite de profundidade/nós, rejeição de DTD/entidades, namespace fiscal, chave/DV e coerência com os campos, protocolo de outra chave rejeitado.
- Verificação SHA-256 na leitura e proibição de sobrescrever original diferente.
- Respostas private/no-store e nosniff; nomes de arquivo derivados de chave numérica validada.
- Nenhum conteúdo fiscal integral em erros/logs novos. Nomes importados escapados na renderização da lista.

## Resultados dos testes

Comando executado:

```bash
node --test tests/entrada-fiscal/*.test.cjs tests/contas-pagar.test.cjs
```

**35 testes passaram, 0 falhas**: 15 do fluxo fiscal/interface e 20 de contas a pagar. Resultado integral em `TESTES-v30.txt`. Node 24, SQLite de teste e requisições HTTP reais contra Express com autenticação/JWT e os modelos/rotas reais; não houve conexão ao TiDB de produção.

Comprovado: importação e preservação byte a byte, download HTTP e cabeçalhos, PDF real e extração de texto, muitos produtos/continuações, código de barras conferido contra um codificador independente, notas sem protocolo, modalidades não suportadas, notas antigas/manual, reanexação, integridade e recusa de sobrescrita, ISO-8859-1/UTF-16, rollback atômico, fornecedores, isolamento SaaS, ausência de autenticação/permissão, XXE/XML inválido, estoque sem mudança nas consultas e ciclo rascunho/finalização/exclusão com estorno.

A persistência foi testada fechando a conexão Sequelize e abrindo outra conexão e instância do serviço sobre o mesmo banco em arquivo. Isso comprova armazenamento fora da memória do serviço; não equivale a um deploy/restart real no Render ou a um teste contra TiDB.

A interface foi exercitada em JSDOM: seleção nenhuma/única/múltipla/manual, Espelho oculto, window.open síncrono antes do fetch, autenticação, Blob, nome do download e bloqueio de pop-up. PDFs fictícios de 2 e 24 páginas foram gerados; primeira página e última continuação foram rasterizadas e inspecionadas visualmente. O exemplo curto está em `exemplos/`.

**Pendente de validação em navegador real:** visualizador PDF, impressão, salvar PDF pelo visualizador, download pelo navegador, recarregar a tela e repetir e persistência após deploy/reinício no Render/TiDB. O Chromium disponível neste ambiente estava sem o executável; não alegamos que esses testes manuais foram realizados. Consulta SEFAZ e todos os demais módulos não foram testados ponta a ponta; seus fluxos de negócio não foram reimplementados. A suíte de contas a pagar e o teste de ciclo de estoque passaram.

## Arquivos alterados

- backend/app.js — ordem de montagem autenticada e roteador runtime existente.
- backend/routes/movimentacoesEstoqueRoutes.js — integração transacional opcional do XML com o salvamento existente.
- backend/routes/entradaDocumentosRoutes.js — endpoints fiscais autenticados.
- backend/services/entradaFiscal/{index.js,xml.js,danfe.js,code128.json} — armazenamento, validação, PDF e padrões de barras.
- backend/scripts/preparar-documentos-entrada.js — preparação incremental da tabela.
- frontend/compras/entrada-mercadoria.{html,js} — importação persistida e integração dos botões, Espelho oculto.
- frontend/compras/entrada-documentos.js — seleção, metadados, downloads e reanexação.
- package.json e package-lock.json — SAX direto, já presente no lockfile.
- tests/entrada-fiscal/{fixture.cjs,documentos.test.cjs,interface.test.cjs} — testes.

O patch completo e o manifesto SHA-256 permitem revisar os arquivos antes da aplicação. Nenhuma credencial, .env, dependência node_modules ou dado fiscal de cliente foi incluído.
