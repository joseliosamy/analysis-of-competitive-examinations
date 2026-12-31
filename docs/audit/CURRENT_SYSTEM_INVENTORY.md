# Inventário técnico do Concurso Analytics

Apêndice da [auditoria](CURRENT_SYSTEM_AUDIT.md). Referência do commit web `ec87dec` e do código local do coletor observado. Nos grupos abaixo, anexe as rotas da coluna central ao prefixo da primeira coluna. O símbolo `/` é a própria rota do grupo. O inventário agrupa os 88 arquivos `route.ts` por função de negócio.

## 1. API web

| Prefixo | Métodos e rotas | Responsabilidade |
| --- | --- | --- |
| `/api/health` | `GET /` | Diagnóstico de processo, banco e configuração de autenticação. |
| `/api/auth` | `GET POST /[...all]` | Integração com Better Auth para autenticação, sessão, cadastro e recuperação. |
| `/api/me` | `GET PATCH /` | Consulta o perfil autenticado e altera o nome de exibição. |
| `/api/exams` | `GET /`, `GET /[examId]`, `POST /[examId]/evaluate`, `PATCH /[examId]/scoring`, `PATCH /[examId]/questions/[questionId]/answer`, `PATCH /[examId]/questions/[questionId]/official` | Lista e detalha provas, avalia e modifica pontuação, resposta ou gabarito. |
| `/api/history` | `GET /`, `GET PATCH DELETE /[examId]`, `GET /compare`, `POST /[examId]/reset-evaluation` | Lista, compara, gera detalhe, edita, remove e reabre avaliação. |
| `/api/imports` | `GET /history`, `GET /[batchId]`, `POST /[batchId]/cancel`, `POST /preview`, `POST /commit` | Controla lote JSON, prévia, pendências, confirmação e histórico. |
| `/api/processing-jobs` | `POST /`, `PUT /local-upload`, `GET /[jobId]`, `POST /[jobId]/start`, `PATCH /[jobId]/draft`, `POST /[jobId]/answers`, `POST /[jobId]/reextract-key`, `POST /[jobId]/resume-classification`, `GET /[jobId]/export`, `POST /[jobId]/commit` | Recebe arquivos, inicia processamento PDF, consulta progresso e revisão, grava ajustes, reextrai, retoma, exporta e confirma. |
| `/api/question-bank` | `GET /`, `POST /answer` | Pesquisa e pagina o catálogo, registra resposta do usuário. |
| `/api/questions` | `GET /catalog`, `POST /filter/preview`, `POST /[questionId]/ai-commentary`, `GET POST /[questionId]/comments`, `PATCH DELETE /[questionId]/comments/[commentId]`, `POST /comments/[commentId]/vote` | Estrutura filtros, calcula prévia de seleção, produz explicação e movimenta comentários e votos. |
| `/api/filter-presets` | `GET POST DELETE /`, `DELETE /[id]` | Lista, grava e remove filtros salvos. A remoção também tem uma entrada que recebe ID pela query. |
| `/api/study-folders` | `GET POST /`, `PATCH DELETE /[id]`, `GET /[id]/performance`, `POST /[id]/restore` | Lista, cria, edita, exclui, restaura e calcula desempenho da pasta. |
| `/api/study-notebooks` | `GET POST /`, `GET PATCH DELETE /[id]`, `GET /[id]/question/[position]`, `POST /[id]/answer`, `PATCH /[id]/progress`, `PATCH /[id]/question-state`, `GET /[id]/summary`, `POST /[id]/ai-commentary`, `POST /[id]/restore`, `POST /[id]/wrong-notebook` | Gera e organiza cadernos, serve a questão ativa, registra resposta, progresso e estado individual, produz resumo, comentário e caderno de revisão. |
| `/api/analytics` | `GET /dashboard`, `GET /platform-questions`, `POST /pageview` | Agrega desempenho de provas e questões e coleta evento de acesso. |
| `/api/taxonomy` | `GET /tree`, `GET /search`, `GET POST /subjects`, `PATCH DELETE /subjects/[id]`, `POST /subjects/reorder`, `POST /nodes`, `GET PATCH DELETE /nodes/[id]`, `POST /nodes/[id]/move`, `POST /nodes/reorder` | Consulta e administra matérias, nós e ordenação. |
| `/api/simulator` | `GET /catalog`, `POST /simulate`, `POST /imports/preview`, `POST /imports/commit` | Consulta base histórica, calcula comparação e incorpora um lote histórico. |
| `/api/admin` | `GET /access`, `GET PATCH /maintenance`, `GET /usage`, `PATCH /usage/limits`, `GET /governance`, `POST /governance/prune`, `GET /taxonomy-suggestions`, `POST /taxonomy-suggestions/[id]/approve`, `POST /taxonomy-suggestions/[id]/merge`, `POST /taxonomy-suggestions/[id]/reject`, `GET /ingestor/state`, `POST /ingestor/runs`, `GET /ingestor/runs/[runId]`, `POST /ingestor/runs/[runId]/cancel` | Administra manutenção, acessos, consumo, retenção, sugestões taxonômicas e fila remota. |
| `/api/internal` | `GET /catalog-snapshot`, `POST /ingest-v2`, `POST /prune-telemetry`, `POST /ingestor/heartbeat`, `POST /ingestor/runs/[runId]/log`, `POST /ingestor/runs/[runId]/finish` | Integra acervo com catálogo, ingestão, poda e comunicação do agente. |

Fontes. [Handlers do App Router](../../src/app/api), [proteção de sessão](../../src/server/auth/session.ts), [autorização interna](../../src/server/security/internal-token.ts).

## 2. Extrator FastAPI

1. `GET /health` informa saúde do worker.
2. `POST /extract/exam` extrai caderno, questões, opções, materiais e metadados.
3. `POST /extract/key` extrai gabarito preliminar ou definitivo e seleciona o caderno quando aplicável.
4. `POST /extract/omr` lê marcações da folha e pode entregar diagnósticos ou dados para fallback.
5. `GET /tasks/{task_id}` consulta estado e progresso de tarefas assíncronas locais.
6. `POST /validate/v2` valida material contra o contrato canônico do extrator.

Fonte. [Aplicação FastAPI](../../services/extractor/app.py).

## 3. CLI `ingestor`

1. `status` mostra a configuração operacional e o estado geral do pipeline.
2. `sync-catalog` atualiza localmente o snapshot da taxonomia e dos fingerprints.
3. `discover` busca cadernos e gabaritos nas fontes registradas.
4. `download` baixa os documentos descobertos e inicia o pareamento.
5. `review-pairs` consulta ou resolve candidatos de pareamento que exigem revisão.
6. `process` extrai, enriquece, valida, classifica e encaminha itens do pipeline.
7. `test-extract` exercita a extração em um caderno/gabarito selecionado.
8. `publish` prepara a entrega GitOps dos itens aprovados.
9. `run-cycle` orquestra as fases do processamento de um lote.
10. `report` agrega status, filas, qualidade e consumo.
11. `spider-canary` verifica se as entradas das fontes continuam respondendo como esperado.
12. `spider-resume` reativa fontes pausadas.
13. `promote-media` processa promoção de figuras elegíveis para R2.
14. `reconcile-taxonomy` aplica reconciliação com a taxonomia disponível.
15. `verify-golden` roda a suíte de referência de extração e mídia.
16. `worker` conecta a máquina ao painel remoto, consulta a fila e comunica execução e resultados.
17. `run-marathon` executa coleta longa dividida em microlotes.
18. `export-unclassified` exporta itens pendentes de classificação para processamento externo.
19. `import-classifications` reaplica classificações processadas externamente.
20. `catalog-links` coleta referências para download manual.
21. `scan-dropzone` reconhece documentos colocados na pasta de entrada manual.

O painel ainda tem operações específicas de stand-by e reprocessamento de retidas, tratadas no protocolo do worker. Os scripts Windows automatizam ciclo diário e inicialização do agente.

Fontes. [CLI](../../services/local-ingestor/src/local_ingestor/cli.py), [worker remoto](../../services/local-ingestor/src/local_ingestor/core/remote_worker.py), [scripts Windows](../../services/local-ingestor/scripts).

## 4. Scripts web e GitOps

1. `seed-admin.mjs` cria ou promove a conta de administrador com credenciais em variáveis de ambiente.
2. `seed-canonical-taxonomy.ts` carrega a taxonomia canônica inicial no banco configurado.
3. `backfill-qb-from-exams.ts` preenche `qb_*` a partir de provas legadas e serve aos testes de migração lógica.
4. `export-v2-schema.ts` exporta o contrato de importação usado pelos produtores de dados.
5. `import-historical-package.ts` inspeciona e incorpora pacotes históricos para notas de corte.
6. `validate_and_push.py` valida a estrutura dos JSONs GitOps e envia os arquivos aprovados à aplicação.

Fontes. [Scripts da aplicação](../../scripts), [script de sincronização do acervo](<D:/dev/concurso-analytics-data/scripts/validate_and_push.py>).
