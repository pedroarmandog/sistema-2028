# PetHub — fotos de produtos v7

## Causa confirmada no log

`Unknown column 'imagemVersoes' in 'field list'`

O processamento e o envio da foto chegaram à gravação do cadastro, mas o UPDATE foi rejeitado porque o banco não possui a coluna das versões otimizadas. O endereço `/uploads/produtos/...` é uma rota do PetHub que pode servir objetos privados do Cloudflare R2; não significa, por si só, gravação no disco temporário do Render.

## Aplicar

1. Faça backup do banco e dos arquivos que serão substituídos.
2. Extraia o ZIP e copie a pasta `backend` sobre o projeto, mantendo os caminhos. Há arquivos completos e dois arquivos novos; aplique todos juntos.
3. Publique no Render pelo fluxo habitual.
4. No Shell do Render, na raiz do projeto, execute:

```bash
node backend/scripts/preparar-imagens-produtos.js
```

O script acrescenta somente `itens.imagemVersoes` como JSON opcional, quando ausente. Não modifica custo, preço, saldo, imagem anterior, IDs ou empresa proprietária. É idempotente e não usa force, alter/sync ou recriação da tabela. A alteração de esquema deve ser executada fora dos horários de maior uso conforme seu procedimento de produção.

5. Aguarde `IMAGENS_PRODUTOS_PREPARADAS:` com o resultado da preparação.
6. Abra o produto existente, selecione a foto novamente e clique em Salvar.
7. Reabra Meus Itens e atualize a página para conferir a miniatura.

**Não apague nem recadastre os produtos.** A tentativa que falhou pode ter enviado arquivos ao R2, mas não confirmou o vínculo no cadastro. Esta entrega não tenta adivinhar qual arquivo sem vínculo pertence a cada item, nem exclui arquivos antigos. É necessário salvar novamente a foto cuja tentativa falhou.

## Compatibilidade

Enquanto a coluna ainda não foi preparada, a referência principal da foto pode ser salva na coluna `imagem` já existente; a leitura da miniatura continua pelo caminho compatível. Depois da preparação, as versões otimizadas passam a ser persistidas normalmente. A compatibilidade é limitada à coluna opcional e não esconde indisponibilidade do banco ou erro de outra coluna.

Não há mudança de frontend, layout, dependências, build command ou variáveis do R2. Os arquivos do módulo de mídia e a autenticação não foram substituídos. Configurações existentes do Cloudflare R2 devem ser mantidas.

A pasta `tests` e o diretório de evidências são para validação em ambiente isolado, não para executar contra dados reais. Oito testes específicos foram aprovados. Não foi feita publicação nem migração no seu Render durante esta conversa.
