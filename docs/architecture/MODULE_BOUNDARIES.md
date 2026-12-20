# Arquitetura Modular e Fronteiras — `MODULE_BOUNDARIES.md`

## 1. Diagrama C4 Nível 3 — Módulos e Dependências

A aplicação é organizada em **9 módulos funcionais** dentro de `src/modules/`, apoiados por `src/domain/` (núcleo puro), `src/server/` (infraestrutura DB/Auth) e `src/components/` (Design System).

```mermaid
flowchart LR
    AUTH["authentication\n(Sessao e Auth Guard)"]
    EXAMS["exams\n(Provas e Regras)"]
    QUESTIONS["questions\n(Questoes e Respostas)"]
    TAXONOMY["taxonomy\n(Materias e Arvore)"]
    IMPORTS["imports\n(Ingestao JSON)"]
    ASSESS["assessment\n(Motor de Calculo Puro)"]
    ANALYTICS["analytics\n(Roll-up e Dashboard)"]
    HISTORY["history\n(Evolucao e Comparacao)"]
    SEARCH["search\n(Busca e Filtros)"]

    EXAMS --> AUTH
    QUESTIONS --> EXAMS
    QUESTIONS --> TAXONOMY
    QUESTIONS --> ASSESS
    IMPORTS --> EXAMS
    IMPORTS --> QUESTIONS
    IMPORTS --> TAXONOMY
    IMPORTS --> ASSESS
    ANALYTICS --> ASSESS
    ANALYTICS --> TAXONOMY
    ANALYTICS --> QUESTIONS
    HISTORY --> ANALYTICS
    HISTORY --> EXAMS
    SEARCH --> TAXONOMY
    SEARCH --> QUESTIONS
    SEARCH --> EXAMS
```

> **Regra anti-ciclo entre módulos:** As dependências formam um grafo acíclico dirigido (DAG). Módulos inferiores (`authentication`, `assessment`, `taxonomy`) nunca importam módulos orquestradores superiores (`imports`, `analytics`, `history`).

---

## 2. Estrutura de Diretórios Planejada

```text
src/
├── app/
│   ├── (public)/                  # /, /login, /register (SEO publico)
│   ├── (app)/                     # Area autenticada (noindex, App Shell)
│   │   ├── dashboard/
│   │   ├── subjects/
│   │   ├── exams/
│   │   ├── imports/
│   │   ├── history/
│   │   ├── taxonomy/
│   │   └── settings/
│   └── api/                       # Route Handlers (/api/auth/*, /api/imports/*, /api/search, /api/health)
├── modules/
│   ├── authentication/
│   ├── exams/
│   ├── questions/
│   ├── taxonomy/
│   ├── imports/
│   ├── assessment/
│   ├── analytics/
│   ├── history/
│   └── search/
├── components/
│   ├── ui/                        # Primitivos shadcn/ui
│   ├── layout/                    # Sidebar, Header, Breadcrumbs
│   ├── charts/                    # ChartContainer, EvolutionChart, ComparisonChart
│   └── domain/                    # MetricCard, TaxonomyTree, SubjectPerformancePanel
├── server/
│   ├── db/                        # Conexao Neon, Drizzle schema, migrations
│   ├── auth/                      # Configuracao Better Auth + requireUser()
│   └── audit/                     # AuditEventRepository
└── lib/                           # Formatacao pt-BR, datas, cn, Result/Error types
```

---

## 3. Especificação dos 9 Módulos e Serviços

### 3.1. `authentication` — Serviço: `AuthService`
- **Responsabilidade:** Cadastro, login, gerenciamento de sessão, encerramento de sessão e fornecimento de `requireUser()` para todos os demais módulos.
- **Dados manipulados:** `users`, `sessions`, `accounts`, `verifications`.
- **Regras de negócio:** `BR-023` (isolamento por proprietário).
- **Operações:** `signUp`, `signIn`, `signOut`, `getCurrentSession`, `requireUser`.
- **Dependências:** `server/db`, Better Auth.
- **Testes:** Fluxo de login/logout, proteção de rotas sem cookie, bloqueio de acesso cruzado entre usuários.

### 3.2. `exams` — Serviço: `ExamService`
- **Responsabilidade:** Ciclo de vida de provas/simulados, regras de pontuação por prova, presets do usuário e cálculo de estado da prova (`DRAFT`, `INCOMPLETE`, `ANALYZED`, `CORRECTED`).
- **Dados manipulados:** `exams`, `scoring_presets`, `exam_subject_weights`, `audit_events`.
- **Regras de negócio:** `BR-005`, `BR-006`, `BR-020`, `BR-023`.
- **Operações:** `listExams`, `getExamById`, `createExam`, `updateExam`, `updateScoringRule`, `deleteExam`, `manageScoringPresets`.
- **Dependências:** `authentication`, `assessment` (para resumo da prova), `audit`.
- **Testes:** CRUD completo, regras independentes no mesmo concurso, recálculo pós-alteração de regra, exclusão sem apagar taxonomia compartilhada.

### 3.3. `questions` — Serviço: `QuestionService`
- **Responsabilidade:** Gestão de questões da prova (múltipla escolha configurável e certo/errado), respostas marcadas, gabaritos oficiais, anulações, pendências e edição controlada com auditoria.
- **Dados manipulados:** `exam_questions`, `question_classifications`, `audit_events`.
- **Regras de negócio:** `BR-001`, `BR-002`, `BR-004`, `BR-010`, `BR-011`, `BR-016`, `BR-020`.
- **Operações:** `listQuestionsByExam`, `getQuestionById`, `createQuestion`, `updateQuestion`, `correctAnswerOrKey`, `toggleVoidStatus`, `reclassifyQuestion`.
- **Dependências:** `exams`, `taxonomy`, `assessment`, `audit`.
- **Testes:** Unicidade de `questionNumber`, alternativas dinâmicas (2–6+), diferenciação `BLANK` vs `MISSING`/`PENDING`, propagação de recálculo e geração de `audit_events`.

### 3.4. `taxonomy` — Serviço: `TaxonomyService`
- **Responsabilidade:** Gestão de matérias e da árvore hierárquica de profundidade ilimitada, resolução de caminhos, prevenção de ciclos, homônimos e mesclagem de categorias duplicadas.
- **Dados manipulados:** `subjects`, `topic_nodes`, `topic_node_closure`, `question_classifications`, `audit_events`.
- **Regras de negócio:** `BR-012`, `BR-013`, `BR-014`, `BR-016`, `BR-017`.
- **Operações:** `listSubjects`, `getTaxonomyTree`, `createSubject`, `createTopicNode`, `renameTopicNode`, `moveTopicNode`, `mergeTopicNodes`, `deleteOrArchiveTopicNode`, `findSimilarNodes`, `resolveOrCreatePaths`, `listEmptyCategories`.
- **Dependências:** `authentication`, `audit`.
- **Testes:** Ramos assimétricos (1 a 10+ níveis), nós homônimos independentes, bloqueio de ciclos no `move`, bloqueio de delete em cascata, `merge` preservando todas as questões e sincronização exata de `topic_node_closure`.

### 3.5. `assessment` — Serviço / Motor Puro: `AssessmentEngine` (`AssessmentService`)
- **Responsabilidade:** Núcleo puro e determinístico que classifica cada questão (`CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`) e computa os 11 indicadores matemáticos oficiais.
- **Dados manipulados:** Estruturas imutáveis em memória (`QuestionEvaluationInput`, `ScoringRule`, `AssessmentSummary`).
- **Regras de negócio:** `BR-001` a `BR-009`.
- **Operações:** `classifyQuestion`, `scoreQuestion`, `evaluateQuestionSet`, `calculateMetrics`.
- **Dependências:** **Nenhuma** (zero dependências de banco ou framework).
- **Testes:** Cobertura ≥ 90% incluindo obrigatoriamente `TC-MATH-01` a `TC-MATH-08`, denominadores zero, pesos e todas as políticas de anulação.

### 3.6. `imports` — Serviço: `ImportService`
- **Responsabilidade:** Orquestração completa da ingestão JSON: validação em 9 camadas, detecção de duplicidade por hash, identificação de categorias desconhecidas, geração de prévia, confirmação transacional (bulk insert ACID) e histórico de lotes.
- **Dados manipulados:** `import_batches`, `import_items`, mais gravação coordenada em `exams`, `subjects`, `topic_nodes`, `topic_node_closure`, `exam_questions` e `question_classifications`.
- **Regras de negócio:** `BR-002`, `BR-003`, `BR-011`, `BR-017`, `BR-018`, `BR-019`, `BR-024`.
- **Operações:** `previewJsonImport`, `commitJsonImport`, `listImportBatches`, `getImportBatchDetail`, `exportPromptWithTaxonomy`.
- **Dependências:** `exams`, `questions`, `taxonomy`, `assessment`.
- **Testes:** 9 camadas de validação, prévia com categorias desconhecidas, rollback total em falha simulada, idempotência/alerta por `source_hash` e importação corrigida (`CORRECTED`).

### 3.7. `analytics` — Serviço: `AnalyticsService`
- **Responsabilidade:** Consolidação estatística multi-nível (global, por prova, por matéria e por subárvore recursiva), garantia anti-duplicidade (`COUNT(DISTINCT question_id)`), identificação de matérias críticas/melhores e erros recorrentes.
- **Dados manipulados:** Leitura agregada sobre `exams`, `exam_questions`, `subjects`, `topic_nodes`, `topic_node_closure`, `question_classifications`.
- **Regras de negócio:** `BR-007`, `BR-008`, `BR-009`, `BR-015`, `BR-016`, `BR-022`.
- **Operações:** `getDashboardSummary`, `getSubjectPerformanceList`, `getHierarchicalPerformanceTree`, `getRecurringErrorTopics`, `getUnclassifiedSummary`.
- **Dependências:** `assessment`, `taxonomy`, `questions`.
- **Testes:** Roll-up em 5+ níveis sem contagem dupla, questões não classificadas isoladas, filtros combinados consistentes e benchmark com 10.000 questões.

### 3.8. `history` — Serviço: `HistoryService`
- **Responsabilidade:** Histórico cronológico de provas, série temporal de evolução e comparador de provas heterogêneas com variação em pontos percentuais (`p.p.`) e nota líquida contextualizada.
- **Dados manipulados:** Leitura coordenada de `exams`, `exam_questions`, `subjects`, `topic_nodes`, `audit_events`.
- **Regras de negócio:** `BR-009`, `BR-020`, `BR-021`.
- **Operações:** `getExamHistory`, `getPerformanceEvolutionSeries`, `compareExams`, `getExamAuditTimeline`.
- **Dependências:** `analytics`, `exams`.
- **Testes:** Ordenação cronológica por `takenAt`, comparação de provas com regras e quantidades diferentes, exibição de `—` em matérias ausentes e variação exata em `p.p.`.

### 3.9. `search` — Serviço: `SearchService`
- **Responsabilidade:** Pesquisa textual em português e filtragem combinada unificada de provas, categorias taxonômicas (com caminho completo) e questões (incluindo descendentes de qualquer nó selecionado).
- **Dados manipulados:** Consultas indexadas (`to_tsvector`, `pg_trgm`, `topic_node_closure`) sobre `exams`, `subjects`, `topic_nodes`, `exam_questions`.
- **Regras de negócio:** `BR-012`, `BR-013`, `BR-015`, `BR-022`.
- **Operações:** `globalSearch`, `searchTaxonomyWithPaths`, `searchQuestionsPaginated`.
- **Dependências:** `taxonomy`, `questions`, `exams`.
- **Testes:** Busca por `"Salário-família"` retornando caminho completo e descendentes, busca por número de questão/banca/prova e filtros combinados paginados.

---

## 4. Separação Rígida de Responsabilidades

| Camada | Faz | **Proibido Fazer** |
| --- | --- | --- |
| **Frontend (UI)** | Apresentação, interações, navegação, estado visual, formulários, validação instantânea de UX, exibição de métricas já calculadas. | Acessar banco de dados, executar fórmulas oficiais de pontuação, confiar em controle visual como segurança, calcular roll-ups sobre milhares de questões brutas no navegador. |
| **Backend (Services + Domain)** | Autenticação, autorização por `userId`, validação Zod definitiva, Motor de Avaliação, resolução taxonômica, transações ACID, agregações SQL. | Retornar registros sem filtro `userId`, aceitar resultados pré-calculados da IA como verdade oficial, vazar stack traces ou segredos. |
| **Database (PostgreSQL)** | Integridade referencial (FKs), constraints (`CHECK`, `UNIQUE`), transações ACID, índices B-Tree/GIN e armazenamento confiável. | Conter lógica de apresentação ou regras de interface. |
