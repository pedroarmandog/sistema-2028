# PetHub — Correção da finalização de entradas XML — v31

Pacote cumulativo: contém o v30 de XML/DANFE e a correção v31. Base do projeto: commit f4dd78474e7b6d85e609d05b867e342c5de5cb6c do sistema-2028. Não foi publicado nem aplicado em produção.

## Causa confirmada pelo log

A mensagem `[Movimentação estoque] Cannot read properties of undefined (reading 'create')` corresponde à gravação do histórico do estoque. `backend/routes/movimentacoesEstoqueRoutes.js` recebe os modelos de `backend/models/index.js`, mas esse registro não exportava `HistoricoEstoque`. O serviço tentava chamar `HistoricoEstoque.create`, encontrava undefined e a transação falhava.

A falha não foi causada por você deixar o cadastro incompleto no modal. Retomar o rascunho e finalizar pela tela de entrada é um fluxo válido. A operação transacional deve criar/reaproveitar os produtos e movimentar estoque/custos/histórico juntos. Se falhar, desfaz as gravações daquela transação e mantém o rascunho. Isso não apaga produtos que você já tinha cadastrado separadamente no modal, em transações anteriores.

A ausência do modelo não foi detectada pelos testes anteriores porque o ambiente de teste montava os modelos separadamente, já incluindo o histórico. Corrigimos a exportação e os testes fiscais agora exercitam o objeto de exportação real do registro central usado pelo app.

## Correções

- `backend/models/index.js`: exporta o modelo existente `HistoricoEstoque`. Não cria outro modelo ou tabela.
- `backend/routes/movimentacoesEstoqueRoutes.js`: aceita os unitários com várias casas decimais encontrados no XML, normalizando para os centavos suportados pelo cadastro de custo antes da conversão por fator. O XML e os valores fiscais originais permanecem intocados. Quantidades e fatores continuam com as validações existentes.
- `frontend/compras/entrada-manual.js`: IDs locais únicos para cada linha, incluindo rascunhos que tinham IDs repetidos. Isso evita editar/remover a linha errada.
- Ao abrir `?id=...`, a nota é carregada pelo ID do servidor; não recebe por cima os itens temporários de outra importação no navegador.
- O import direto preserva dados/vínculos/fator que já existiam nos itens.
- Removidas as chamadas `updateStatistics` e `loadDashboardData`, que não existem nessa página e causavam os dois ReferenceError mostrados no console.
- Salvamentos de rascunho não correm em paralelo. Finalizar espera o salvamento em andamento, bloqueia clique repetido e autosave até a conclusão. Depois do sucesso, o ID é mantido e o autosave não volta a criar ou rebaixar a nota para pendente.
- A tela exige a confirmação do backend de estoque processado e nota concluída. Foi removido o fallback que tentava criar produtos e acrescentar estoque pelo navegador após o lançamento; só o backend movimenta estoque, na transação.
- Textos de itens são escapados nos atributos da tabela.
- `frontend/compras/entrada-manual.html`: nova versão do script para invalidar o cache antigo.

Os avisos de dashboard como “elemento ... não encontrado, pulando carregamento” são diferentes dos ReferenceError. A correção não altera os widgets do dashboard nem os outros módulos.

## Aplicação

1. Faça backup do código e banco atuais.
2. Compare o patch se houve mudanças no projeto depois da base indicada. Copie os arquivos do pacote para a raiz preservando os demais arquivos. É uma sobreposição, não um repositório completo.
3. Instale as dependências pelo procedimento habitual do projeto (`npm install` ou `npm ci`) e faça o deploy/reinicie o backend.
4. Esta correção de finalização **não exige nova migração**. Se você ainda não preparou a tabela dos XMLs do v30, execute na raiz, com a configuração de banco habitual:

```bash
node backend/scripts/preparar-documentos-entrada.js
```

Esse script prepara somente a tabela complementar dos XMLs. Não executa sync global/alter/force, não recalcula estoque e não altera notas antigas.

5. Atualize a página com Ctrl+F5. O script deve aparecer como `entrada-manual.js?v=20261208-entrada31`, em vez de `v=20261125-granel1`.
6. Reabra a nota pendente já existente e finalize. **Não é necessário reimportar a nota nem cadastrar de novo produtos que já existem.** A entrada original continua com seu ID. Confira os produtos e o histórico após a finalização.

O pacote não modifica WhatsApp, clínica, planos ou permissões desses módulos.

## Notas antigas: XML e DANFE

Na listagem, marque o **checkbox** da nota para habilitar os documentos. Clicar na linha abre a edição da entrada.

- Se o original estiver na tabela persistente do v30, ou em uma coluna legada de XML da própria entrada e empresa, ele pode ser baixado e usado para gerar o PDF.
- Se só foram salvos fornecedor, chave e itens, esses campos não permitem recuperar a assinatura, o protocolo e o restante do arquivo original. O sistema informa a ausência e não inventa um XML.
- Para uma entrada antiga com chave fiscal válida e sem original disponível, use **Vincular XML original**. Confere chave, número, série e total; não cria outra entrada, não altera estoque/custos/financeiro e não sobrescreve um arquivo original diferente.
- Entrada manual sem chave fiscal não recebe um documento artificial.
- Não houve acesso ao banco de produção para inspecionar especificamente o XML da nota 60002 ou backups do Render. Portanto, não é possível afirmar que esse arquivo esteja recuperável no seu banco. Se a tela informar que está ausente, será preciso obter o original com o fornecedor/contador e vinculá-lo à nota.
- Não buscamos documentos em tabela global sem autoria de empresa comprovada. A segurança entre empresas é preservada.

O v31 mantém o alcance fiscal do v30: NF-e modelo 55, versões 3.10/4.00, impressão retrato/paisagem e emissão normal/SVC. Outros formatos suportam somente o armazenamento/download quando a estrutura é válida. Não há verificação criptográfica da assinatura, validação XSD completa ou consulta da situação atual na SEFAZ. Detalhes técnicos do PDF, rotas, tabela e limites constam do relatório anterior em `referencia-v30/`; a contagem atual e a integração de modelos são as deste relatório v31.

## Validação executada

```bash
node --test tests/entrada-fiscal/*.test.cjs tests/contas-pagar.test.cjs
```

**42 testes passaram, 0 falhas.** Log completo incluído no pacote.

- Registro de produção exportando o histórico.
- Importar, salvar parcialmente, reabrir e finalizar quatro itens, misturando produto já vinculado e novos produtos; quantidades, custos, empresa e quatro registros de histórico conferidos.
- Repetir a finalização confirmada sem duplicar o estoque.
- Falha de gravação de histórico reverte produtos/estoque e permite retomar a nota posteriormente.
- Após concluir a entrada: download dos bytes idênticos ao XML importado e geração de PDF real continuam funcionando.
- Notas antigas com e sem original, reanexação sem alterar o lançamento, entrada manual, permissões e acesso por outra empresa.
- Interface com quatro linhas, IDs únicos, edição apenas da linha escolhida, sessão temporária de outra nota ignorada e ausência dos ReferenceError.
- Finalizar com clique repetido, autosave em andamento, sucesso, HTTP 500 e resposta sem confirmação: não há novas entradas ou lançamentos paralelos de estoque pelo navegador.
- Demais testes do v30 e 20 testes de contas a pagar passaram.
- Verificação de sintaxe e `git diff --check` passaram.

Os testes usam Express/HTTP, Sequelize/SQLite de teste, PDFs reais e JSDOM. **Não foram feitos lançamentos no banco da sua empresa nem testes em um navegador real/Render/TiDB de produção.** Abertura, impressão e download no visualizador do navegador continuam precisando de conferência após o deploy. O arquivo do XML da nota 60002 não foi disponibilizado para teste.

## Arquivos específicos desta correção

- backend/models/index.js
- backend/routes/movimentacoesEstoqueRoutes.js
- frontend/compras/entrada-manual.js
- frontend/compras/entrada-manual.html
- tests/entrada-fiscal/fixture.cjs
- tests/entrada-fiscal/retomada.test.cjs
- tests/entrada-fiscal/manual-interface.test.cjs

Os demais arquivos do ZIP são a implementação de documentos do v30, incluída para manter o pacote cumulativo. Há um patch completo contra a base e manifesto SHA-256. Nenhum .env, credencial, node_modules ou documento fiscal real de cliente foi incluído.
