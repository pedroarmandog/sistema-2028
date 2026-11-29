# PetHub — Planos e Pacotes · reformulação visual v2

Pacote de arquivos completos para copiar sobre o projeto existente. Não é um instalador e não requer aplicar correções no Windows.

1. Faça uma cópia dos arquivos atuais do seu projeto antes de substituir.
2. Extraia o ZIP. Copie as pastas `frontend` e `backend` para a pasta principal do projeto, onde está o `package.json`, mesclando as pastas e substituindo os arquivos de mesmo nome. Não apague suas pastas inteiras.
3. Copie `tests` se quiser manter os testes de regressão novos no repositório.
4. Publique as alterações do backend no Render e do frontend na hospedagem já utilizada pelo PetHub. É necessário publicar os dois: a interface usa o novo endpoint de análise.
5. Reabra Atendimento → Planos e Pacotes e atualize a página com Ctrl + F5.

## Banco e dependências

Não há nova migration, tabela, coluna, pacote npm ou mudança no `package.json` nesta entrega. O módulo Planos e Pacotes precisa estar previamente instalado e preparado, como na versão anterior. O ZIP não substitui a instalação inicial do módulo.

## O que muda

- Área de conteúdo das seis abas; menu lateral e cabeçalho global preservados.
- Abas com ícones, indicadores em dois níveis e gráfico de contratações reais.
- Gráfico de 6/12 meses e intervalo personalizado, com tooltip e pontos acessíveis por teclado.
- Próximas renovações com fotos existentes ou ícone quando não há foto.
- Meus planos em cards ou tabela.
- Modal de plano centralizado, serviços em linhas, switches e resumo financeiro ao digitar.
- Tabelas com situações de pagamento, identificação de pet/tutor e progresso do consumo.
- Configurações em oito seções, mantendo os campos existentes.
- Erros de preenchimento visíveis dentro do modal. Cliente e pet precisam ser selecionados nos resultados da busca, não apenas digitados.

A apresentação respeita `--color-primary` e as variáveis de superfície/texto da empresa. Não há indicadores demonstrativos inseridos no produto. Crescimento só aparece quando há base de comparação válida.

## Validação

369 testes automatizados aprovados na regressão geral. Depois do ajuste de consultas em lote do novo endpoint, os 34 testes de Planos e Pacotes foram executados novamente e aprovados.

A revisão visual em navegador e dispositivos reais permanece pendente: os navegadores disponíveis não alcançaram o servidor local de teste. Não houve acesso nem alteração no banco de produção durante esta entrega.

Consulte `RELATORIO-REDESIGN.md` para escopo, evidências e limitações.
