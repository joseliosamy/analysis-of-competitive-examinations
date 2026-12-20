# Contratos de API e Comunicação Interna — `API_CONTRACTS.md`

## 1. Estratégia de Comunicação Frontend ↔ Backend (`ADR-010`)

A aplicação usa o padrão idiomático do **Next.js App Router**, evitando duplicação desnecessária de endpoints REST quando Server Components e Server Actions entregam tipagem ponta a ponta mais limpa:

| Padrão | Quando Usar | Motivo |
| --- | --- | --- |
| **Server Components (RSC)** | Carregamento inicial de páginas analíticas (`/dashboard`, `/subjects`, `/exams`, `/history`, `/taxonomy`) | Zero waterfall no cliente, acesso direto ao `Service` no servidor, menor bundle JS. |
| **Server Actions** | Mutações de formulários e ações interativas (CRUD de provas, edição de questões, criar/mover/mesclar taxonomia, presets) | Tipagem fim-a-fim, validação Zod, proteção CSRF nativa e `revalidateTag` integrado. |
| **Route Handlers (`/api/*`)** | Autenticação Better Auth (`/api/auth/[...all]`), **Importação JSON** (upload `multipart/form-data` ou JSON até 2 MB com códigos HTTP explícitos `413`/`422`/`409`), **Busca assíncrona / Autocomplete** (`/api/search`), **Exportações futuras** e `/api/health`. | Melhor semântica HTTP para payloads grandes, uploads, rate limiting e consumo assíncrono em debounce. |

### Envelope Padrão de Resposta (Server Actions e Route Handlers)
```text
Sucesso: { ok: true, data: T }
Erro:    { ok: false, error: { code: ErrorCode, message: string, details?: FieldError[] } }
```
**Códigos HTTP / Erro padronizados:** `UNAUTHORIZED (401)`, `FORBIDDEN (403)`, `NOT_FOUND (404)`, `VALIDATION_ERROR (400/422)`, `PAYLOAD_TOO_LARGE (413)`, `CONFLICT (409)`, `RATE_LIMITED (429)`, `INTERNAL_ERROR (500)`.

---

## 2. Contratos por Módulo

### 2.1. Provas (`ExamService`)
| Operação | Tipo / Rota | Entrada | Saída | Validação & Auth | Erros Possíveis | Regras |
| --- | --- | --- | --- | --- | --- | --- |
| Listar provas | RSC / `GET /api/exams` | Filtros (`search`, `board`, `contest`, `originType`, `dateFrom`, `dateTo`, `page`, `pageSize`) | `{ items: ExamListItem[], total, page }` | `requireUser()` + Zod query | `401`, `400` | `BR-022`, `BR-023` |
| Consultar prova | RSC (`exams/[id]`) | `examId: UUID` | `ExamDetail + AssessmentSummary + SubjectBreakdown[]` | `requireUser()` + ownership `userId` | `401`, `404` | `BR-007`, `BR-023` |
| Criar prova | Action `createExamAction` | `CreateExamInput` (metadados + `scoringRule`) | `{ examId, status: 'DRAFT' }` | `requireUser()` + Zod estrito | `401`, `422` | `BR-005`, `BR-006` |
| Atualizar prova | Action `updateExamAction` | `examId`, `version`, campos atualizados | `ExamDetail` recalculado | `requireUser()` + ownership + versão | `401`, `404`, `409`, `422` | `BR-005`, `BR-020` |
| Excluir prova | Action `deleteExamAction` | `examId`, `confirm: true` | `{ deletedId }` | `requireUser()` + ownership + transação | `401`, `404`, `422` | `BR-020`, `BR-023` |

### 2.2. Questões (`QuestionService`)
| Operação | Tipo / Rota | Entrada | Saída | Validação & Auth | Erros Possíveis | Regras |
| --- | --- | --- | --- | --- | --- | --- |
| Listar questões | RSC / `GET /api/questions` | Filtros (`examId`, `subjectId`, `topicNodeId`, `outcome`, `q`, `unclassifiedOnly`, `page`, `pageSize`) | `{ items: QuestionItem[], total }` | `requireUser()` + Zod | `401`, `400` | `BR-015`, `BR-022` |
| Consultar questão | RSC / Action `getQuestion` | `questionId: UUID` | `QuestionDetail + EvaluatedOutcome + AuditTimeline[]` | `requireUser()` + ownership | `401`, `404` | `BR-004`, `BR-023` |
| Criar questão | Action `createQuestionAction` | `examId`, `questionNumber`, `questionType`, `options`, `answerState`, `selectedAnswer`, `officialAnswer`, `isVoid`, `classification` | `QuestionDetail` + `ExamSummary` | `requireUser()` + Zod + unicidade número | `401`, `404`, `409`, `422` | `BR-002`, `BR-010`, `BR-011` |
| Atualizar / Corrigir questão | Action `updateQuestionAction` | `questionId`, `version`, campos alterados, `reason?` | `QuestionDetail` + novo `ExamSummary` | `requireUser()` + ownership + transação ACID | `401`, `404`, `409`, `422` | `BR-003`, `BR-004`, `BR-020` |
| Consultar resultados da prova | RSC (`ExamService` + `AssessmentEngine`) | `examId` | `AssessmentSummary` + lista classificada | `requireUser()` + ownership | `401`, `404` | `BR-007`, `BR-008` |

### 2.3. Taxonomia (`TaxonomyService`)
| Operação | Tipo / Rota | Entrada | Saída | Validação & Auth | Erros Possíveis | Regras |
| --- | --- | --- | --- | --- | --- | --- |
| Listar matérias | RSC / Action `listSubjects` | `includeArchived?` | `SubjectSummary[]` | `requireUser()` | `401` | `BR-013`, `BR-023` |
| Consultar árvore | RSC / `GET /api/taxonomy/tree` | `subjectId?`, `includeEmpty?` | `TaxonomyTreeNode[]` (recursivo com contagens) | `requireUser()` | `401`, `404` | `BR-012`, `BR-013` |
| Criar matéria / categoria | Action `createSubjectAction` / `createTopicNodeAction` | `name`, `subjectId`, `parentId?` | `{ id, fullPath }` | `requireUser()` + ownership `parentId` + unicidade entre irmãos | `401`, `404`, `409`, `422` | `BR-012`, `BR-013` |
| Editar categoria | Action `renameTopicNodeAction` | `nodeId`, `name` | `{ id, name, fullPath }` | `requireUser()` + ownership + unicidade irmãos | `401`, `404`, `409`, `422` | `BR-013`, `BR-020` |
| Mover categoria | Action `moveTopicNodeAction` | `nodeId`, `newSubjectId`, `newParentId` | `{ id, newFullPath }` | `requireUser()` + anti-ciclo via `closure` + transação | `401`, `404`, `409`, `422` | `BR-014`, `BR-020` |
| Mesclar categorias | Action `mergeTopicNodesAction` | `sourceNodeId`, `targetNodeId` | `{ targetNodeId, movedQuestionsCount }` | `requireUser()` + anti-ciclo + transação ACID | `401`, `404`, `422` | `BR-014`, `BR-020` |
| Pesquisar categorias | `GET /api/search?type=taxonomy&q=...` | `q` (mín. 2 chars), `subjectId?` | `TaxonomyMatch[]` (com `fullPath` completo) | `requireUser()` + Zod | `401`, `400` | `BR-013`, `BR-022` |

### 2.4. Importações (`ImportService`)
| Operação | Tipo / Rota | Entrada | Saída | Validação & Auth | Erros Possíveis | Regras |
| --- | --- | --- | --- | --- | --- | --- |
| Receber, validar e gerar prévia | `POST /api/imports/preview` | `multipart/form-data` (arquivo `.json`) ou `application/json` (`{ rawJson, targetExamId? }`) | `{ previewBatchId, blockingErrors, warnings, duplicateHashWarning, examPreview, calculatedSummary, unknownCategories[] (com sugestoes) }` | `requireUser()` + limite 2 MB + 9 camadas de validação + rate limit | `401`, `400`, `413`, `422`, `429` | `BR-002`, `BR-003`, `BR-017`, `BR-019`, `BR-024` |
| Confirmar importação (com resoluções) | `POST /api/imports/commit` | `{ previewBatchId, mode: 'CREATE_EXAM' | 'UPDATE_EXISTING', targetExamId?, categoryResolutions: ResolutionMap, allowPendingQuestions: boolean, overrideDuplicateHash?: boolean }` | `{ batchId, examId, importedCount, createdCategoriesCount }` | `requireUser()` + lock otimista de `PREVIEWED` + transação ACID | `401`, `404`, `409`, `422` | `BR-017`, `BR-018`, `BR-019` |
| Cancelar prévia | `POST /api/imports/[batchId]/cancel` | `batchId` | `{ status: 'CANCELLED' }` | `requireUser()` + ownership | `401`, `404` | `BR-018` |
| Consultar histórico de importações | RSC (`/imports`) | `page`, `pageSize` | `{ items: ImportBatchSummary[], total }` | `requireUser()` | `401` | `BR-019`, `BR-023` |

### 2.5. Analytics e Histórico (`AnalyticsService` + `HistoryService`)
| Operação | Tipo / Rota | Entrada | Saída | Validação & Auth | Erros Possíveis | Regras |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard geral | RSC (`/dashboard`) | `AnalyticsFilter` (via `searchParams`) | `{ summary, evolutionSeries, weakestSubjects, strongestSubjects, recurringTopics, unclassifiedCount, pendingCount }` | `requireUser()` + Zod `searchParams` | `401`, `400` | `BR-007`–`BR-009`, `BR-016`, `BR-022` |
| Desempenho por matéria e hierarquia | RSC (`/subjects`) / `GET /api/analytics/taxonomy` | `AnalyticsFilter` + `subjectId?` | `SubjectPerformanceTree[]` (recursivo com roll-up deduplicado) | `requireUser()` + Zod | `401`, `400` | `BR-012`, `BR-015`, `BR-016` |
| Comparação entre provas | RSC (`/history/compare`) | `examIds[]` (2 a 4 UUIDs), `metric` | `{ examsMeta[], overallComparison, subjectRows[] (com delta p.p. e filhos expansíveis) }` | `requireUser()` + ownership de todos `examIds` | `401`, `400`, `404` | `BR-009`, `BR-021` |
| Evolução temporal | RSC (`/dashboard`, `/history`) | `AnalyticsFilter` | `EvolutionPoint[]` (ordenado por `takenAt`) | `requireUser()` | `401`, `400` | `BR-007`, `BR-021` |
