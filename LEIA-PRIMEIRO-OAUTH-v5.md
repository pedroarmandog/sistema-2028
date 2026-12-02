# PetHub Connect — correção OAuth ui_locales (v5)

Esta correção é aplicada sobre a versão v4 do Connect já entregue.

## Causa confirmada

O ChatGPT enviou `ui_locales=pt-PT` ao endpoint `/oauth/authorize`. A lista de parâmetros do backend não incluía esse campo e rejeitava a solicitação com HTTP 400, `INVALID_REQUEST` e “Parâmetros não permitidos”. O consentimento ainda não havia sido aberto.

## Aplicar

1. Guarde uma cópia do arquivo atual `backend/connect/servico.js`.
2. Extraia o ZIP e substitua **somente `backend/connect/servico.js`** no projeto. O arquivo é completo e preserva as correções da v4 de permissões individuais.
3. Faça commit/push e publique no Render pelo fluxo habitual. Aguarde o deploy terminar.
4. No ChatGPT, clique novamente em **Ligar/Conectar** para iniciar uma nova autorização. Não reutilize a URL antiga da tentativa anterior.
5. A solicitação deverá abrir a página de consentimento do PetHub. Confira empresa e módulos, entre na conta do PetHub se solicitado e autorize. Depois confirme o retorno ao ChatGPT.

**Não há migração, novas tabelas, alteração de variáveis ou mudança no build command nesta v5.** Se a v4 já foi preparada, não é necessário executar novamente `preparar-connect.js` para esta correção.

As pastas `tests` e `evidencias-testes` servem para revisão e validação; não precisam ser executadas em produção. O novo teste usa a estrutura de testes entregue na v4. Para repetir a suíte, use um ambiente de desenvolvimento isolado com Node 24, dependências do projeto, SDK do Connect e dependências de `tests/connect` instaladas:

```bash
node --test --test-concurrency=1 tests/connect/*.test.cjs
```

A correção foi testada localmente. Não houve acesso nem publicação automática no seu Render, nem autorização na sua conta real do ChatGPT.
