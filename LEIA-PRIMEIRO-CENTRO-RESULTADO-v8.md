# PetHub — seleção de centro de resultado v8

## Aplicar

1. Faça uma cópia dos arquivos atuais que serão substituídos.
2. Extraia o ZIP e copie a pasta `frontend` sobre o projeto, mantendo os caminhos.
3. Publique no Render pelo fluxo habitual.
4. Abra Novo Produto ou Editar Produto e atualize com Ctrl+Shift+R para carregar os novos scripts.

Não precisa executar script no Shell, migração, alterar variáveis ou modificar build command. A correção de fotos v7 no backend permanece como está.

## Comportamento

- Um clique em Centro de Resultado abre um modal centralizado com indicação de carregamento.
- A lista vem da API autenticada `/api/centros`, com os centros ativos da empresa da sessão.
- A pesquisa fica dentro do modal: não é preciso digitar/apagar o campo do formulário para ver as opções.
- O modal abre com todas as opções disponíveis, mesmo quando já existe um centro preenchido.
- Clicar em uma opção preenche a descrição do centro. A unidade de negócio aparece apenas como informação auxiliar.
- Fechar pelo botão, Escape ou área externa preserva o valor anterior. O produto só é gravado quando você clicar em Salvar no formulário.
- Ao reabrir, a lista é consultada novamente; novos centros e alterações passam a aparecer sem cache local de outra sessão.
- Se a API falhar, o modal informa o erro e oferece Tentar novamente.
- Enter, espaço ou seta para baixo no campo também abrem o seletor. Não é disparado o envio do formulário pelo Enter no campo.

Os arquivos são completos, sem instalador. A pasta de testes e o log são para validação em ambiente isolado. Foram aprovados 16 testes locais; publicação e conferência visual na conta real ainda dependem da aplicação no Render.
