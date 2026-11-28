# Matriz de cobertura e limites

“API” indica requisições HTTP locais; “regressão” inclui testes SQL, serviços, DOM e adaptadores em laboratório. Nenhuma linha representa acesso ou teste no ambiente de produção.

| Área | Inspeção/correção | Evidência e limite |
|---|---|---|
| Dashboard/indicadores | Escopo obrigatório, includes e enriquecimentos | API com 3 JWTs em estoque baixo; regressão de contas e Taxi Dog; demais indicadores por revisão de código |
| Clientes/grupos | CRUD, associação por nome, contagem e paginação | API 3 empresas; manipulação de IDs/body; migração de schema e dados legados |
| Pets/clínica | Dono e tutor validados, bypass master removido | API IDOR e vínculo cruzado; regressão do portal |
| Produtos/serviços/planos | CRUD e exclusão próprios, preços alterados privado | API 3 JWTs; regressão de estoque/quantidades e orçamento; sem execução de todos os planos reais |
| Centros/catálogos/perfis | Fonte única, empresa no schema, JSON privado | API centros/marcas/tags; DOM; revisão CRUD dos demais catálogos; homologar cadastros legados |
| Importação/exportação | Centro ativo, lote/empresa, catálogos reais | Regressão de análise/confirmação de produtos; exportações de catálogo/faturamento via API; XML real não exercitado |
| Estoque/compras/fornecedores | Dono no documento/fornecedor/produto/DANFE | API IDOR de compras; regressão de estoque fracionado; atomicidade de entrada legada é pendência |
| Vendas/PDV/orçamentos | Raiz e referências próprias, sem fallback de empresa | Regressão de cálculo, comprovantes e estoque; revisão de create/update/cancelamento; sem venda real |
| Caixa/pagamentos | Movimento e pagamento manual recebem empresa, pais validados | API CRUD de movimentos; revisão de caixa/posição; nenhum caixa de produção alterado |
| Pagar/receber/financeiro | Consulta de recebível por empresa, cliente próprio, movimentos próprios | API de recebíveis + regressão de contas a pagar; SQL TiDB pendente |
| Relatórios/PDFs | Catálogo real da empresa, enriquecimentos por empresa | API de faturamento/catálogo e regressão dos PDFs; não teste exaustivo de cada template |
| Usuários/permissões/empresa | JWT + associação de banco; Admin central separado | API três empresas e Admin; perfis legítimos locais preservados, sem escalada ao Admin |
| Sessões | UUID não autentica; hash do token e contexto no reaproveitamento | Testes com registro real de sessão; encerramento anônimo negado; sem dispositivos reais |
| Marketing/disparador/lembretes | Escopo por empresa/campanha e contexto dos destinatários | Validação de referências e regressão WhatsApp/IA; nenhuma mensagem real |
| WhatsApp/sessões/filas | Revisão de chaves por empresa e autorização HTTP/SSE | Arquivos centrais de conexão/fila inalterados; sem teste real de QR/reconexão/24h |
| PetHub IA | Escopo nas ferramentas/ações/ciclos/fila, autenticação separada | Suíte IA/API/admin/WhatsApp em laboratório; OpenAI/Meta não chamados |
| App do Tutor | Autenticação própria, conta/cliente/pet e SSE | Regressão do portal e reforço de consultas indiretas; não aparelho real |
| App do Gestor | API privada fora do cache compartilhado | Teste do service worker em VM, sem fallback privado; sem teste em Chrome no aparelho |
| E-commerce | Publicação/admin/gestor/pedido/estoque/financeiro por empresa | Suíte existente, 32 testes; conteúdo publicado é intencionalmente público |
| Push/notificações/SSE | Endpoint e preferências próprios, filtros de assinantes | API impede transferência de subscription ativa; revisão SSE e regressão portal |
| Arquivos/R2 | Ownership de referência e rota privada, padrões de chave | HTTP 200/404/401 e serviço de mídia com armazenamento em memória; ACL/bucket real pendente |
| Fiscal | Rotas authUser e serviços da empresa | Revisão do código/contexto; sem SEFAZ, fornecedor fiscal ou certificado real |
| Admin/backup | Global apenas com authAdmin; modelos privados não herdam acesso global por papel local | Teste de credencial Admin/ERP; sem geração/restauração de backup remoto |
| Comunidade e dados públicos | Aplicação global separada, não é dado privado de uma empresa ERP | Classificação/revisão de integração; não pentest da rede social |
| Rotas internas/debug/fallbacks | Removidos exemplos globais e stubs de compras; debug de dados filtrado | Inventário estático + testes específicos; não garantia sobre código futuramente montado fora da arquitetura atual |

O inventário CSV enumera os arquivos com chamadas detectadas. Quantidade de matches não demonstra ausência de vulnerabilidade. Os limites operacionais, legados pendentes e passos de homologação constam no relatório.
