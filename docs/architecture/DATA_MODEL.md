# Modelo Lógico de Dados e Dicionário de Dados — `DATA_MODEL.md`

Este documento define o modelo relacional lógico completo para o **Neon PostgreSQL (16+)**, incluindo justificativa de inclusão/combinação de entidades, tipos de coluna, chaves, constraints, índices e estratégia de concorrência.

---

## 1. Avaliação das Entidades Candidatas (Seção 7.1)

| Entidade Candidata | Decisão | Justificativa Técnica |
| --- | --- | --- |
| `users` (+ `sessions`, `accounts`, `verifications`) | **Mantida** | Base obrigatória de autenticação (Better Auth) e chave raiz do isolamento multi-tenant (`user_id`). |
| `exams` | **Mantida (com configuração de pontuação embutida)** | Entidade principal da avaliação; embutir os campos tipados de pontuação em `exams` evita um `JOIN` 1:1 obrigatório em toda consulta de nota. |
| `assessment_configurations` | **Combinada em `exams` + `scoring_presets` + `exam_subject_weights`** | Como toda prova possui exatamente 1 regra de pontuação, separá-la em tabela 1:1 apenas adicionaria complexidade. Regras reutilizáveis ficam em `scoring_presets` (`FR-004`) e pesos por matéria em `exam_subject_weights` (`FR-018`). |
| `exam_questions` | **Mantida** | Armazena cada questão numerada, alternativas configuráveis, resposta marcada (`answer_state`/`selected_answer`), gabarito oficial e estado de anulação. |
| `subjects` | **Mantida** | Representa explicitamente a disciplina raiz (matéria), facilitando cores/tokens no dashboard, pesos por matéria na prova e navegação principal. |
| `topic_nodes` | **Mantida** | Nó hierárquico autorreferenciado (`parent_id`) que permite profundidade ilimitada e assimétrica abaixo de `subjects`. |
| `topic_node_closure` | **Adicionada** | Closure Table `(ancestor_id, descendant_id, depth)` mantida transacionalmente; elimina queries N+1 e acelera roll-ups e filtros de subárvore em PostgreSQL. |
| `question_classifications` | **Mantida** | Separa a classificação taxonômica da questão com `is_primary = true` único no MVP, preparando o banco para classificações secundárias futuras (`FR-024`) sem migration destrutiva. |
| `import_batches` | **Mantida** | Garante rastreabilidade do lote, versionamento (`schema_version`), idempotência (`source_hash`) e preservação do `raw_payload` JSONB. |
| `import_items` | **Mantida** | Rastreia item a item o resultado da validação, a categoria sugerida vs resolvida e o vínculo com `exam_question_id` criado/atualizado. |
| `audit_events` | **Mantida** | Registra histórico confiável de alterações relevantes (gabarito, resposta, anulação, regra de pontuação, movimentação/merge de taxonomia — `FR-014`, `BR-020`). |

---

## 2. Dicionário de Dados Completo

> **Convenções globais:** Todas as chaves primárias utilizam `UUID` gerado no banco (`gen_random_uuid()` ou UUIDv7 na aplicação). Timestamps utilizam `TIMESTAMPTZ NOT NULL DEFAULT now()`. Valores de pontuação utilizam `NUMERIC(8,4)` (aritmética decimal exata, sem erro binário de `FLOAT`).

### 2.1. `users` (e tabelas auxiliares de sessão do Better Auth)
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador estável do usuário |
| `email` | `TEXT` | `NOT NULL`, `UNIQUE` | E-mail de login (normalizado em minúsculas) |
| `name` | `TEXT` | `NOT NULL` | Nome de exibição |
| `email_verified` | `BOOLEAN` | `NOT NULL DEFAULT false` | Status de verificação |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados de auditoria |

*(Tabelas `sessions`, `accounts` e `verifications` seguem o schema padrão do Better Auth referenciando `users.id ON DELETE CASCADE`.)*

### 2.2. `scoring_presets`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador do preset |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário |
| `name` | `TEXT` | `NOT NULL` | Nome (ex.: *"Cebraspe +1/-1"*) |
| `points_per_correct` | `NUMERIC(8,4)` | `NOT NULL CHECK (>= 0)` | Pontos por acerto |
| `points_per_wrong` | `NUMERIC(8,4)` | `NOT NULL` | Pontos por erro (pode ser negativo) |
| `points_per_blank` | `NUMERIC(8,4)` | `NOT NULL DEFAULT 0` | Pontos por questão em branco |
| `void_policy` | `TEXT` | `NOT NULL CHECK IN ('EXCLUDE_FROM_TOTAL','AWARD_ALL','CUSTOM_POINTS')` | Política de anuladas |
| `allow_negative_score` | `BOOLEAN` | `NOT NULL DEFAULT true` | Permite nota líquida negativa |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

### 2.3. `exams`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador da prova |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário |
| `name` | `TEXT` | `NOT NULL` | Nome da prova/simulado |
| `contest_name` | `TEXT` | `NULL` | Concurso relacionado |
| `board` | `TEXT` | `NULL` | Banca organizadora |
| `taken_at` | `DATE` | `NOT NULL` | Data de realização |
| `description` | `TEXT` | `NULL` | Observações opcionais |
| `expected_question_count` | `INTEGER` | `NULL CHECK (> 0)` | Quantidade prevista de questões |
| `origin_type` | `TEXT` | `NOT NULL CHECK IN ('OFFICIAL_CONTEST','OWN_SIMULATED','THIRD_PARTY_SIMULATED','PAST_EXAM','CUSTOM_EXAM')` | Origem da avaliação |
| `evaluation_mode` | `TEXT` | `NOT NULL CHECK IN ('MULTIPLE_CHOICE','TRUE_FALSE','MIXED')` | Modalidade |
| `points_per_correct` | `NUMERIC(8,4)` | `NOT NULL DEFAULT 1.0 CHECK (>= 0)` | Regra: acerto |
| `points_per_wrong` | `NUMERIC(8,4)` | `NOT NULL DEFAULT 0.0` | Regra: erro |
| `points_per_blank` | `NUMERIC(8,4)` | `NOT NULL DEFAULT 0.0` | Regra: em branco |
| `void_policy` | `TEXT` | `NOT NULL DEFAULT 'EXCLUDE_FROM_TOTAL'` | Regra: anuladas |
| `allow_negative_score` | `BOOLEAN` | `NOT NULL DEFAULT true` | Permite nota líquida < 0 |
| `status` | `TEXT` | `NOT NULL DEFAULT 'DRAFT' CHECK IN ('DRAFT','INCOMPLETE','ANALYZED','CORRECTED')` | Estado da prova |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Controle de concorrência otimista |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

### 2.4. `exam_subject_weights` (Pesos por Matéria na Prova — `FR-018`)
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `exam_id` | `UUID` | `PK`, `FK -> exams.id ON DELETE CASCADE` | Prova |
| `subject_id` | `UUID` | `PK`, `FK -> subjects.id ON DELETE RESTRICT` | Matéria |
| `weight` | `NUMERIC(8,4)` | `NOT NULL CHECK (> 0)` | Multiplicador de pontuação da matéria na prova |

### 2.5. `subjects`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador estável da matéria |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário |
| `name` | `TEXT` | `NOT NULL` | Nome de exibição (ex.: *"Direito Previdenciário"*) |
| `normalized_name` | `TEXT` | `NOT NULL` | Nome normalizado (minúsculo, sem acentos, espaços colapsados) |
| `color_token` | `TEXT` | `NULL` | Token de cor do Design System |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | Arquivamento lógico opcional |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

- **Constraint:** `UNIQUE (user_id, normalized_name)`

### 2.6. `topic_nodes`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador estável do assunto/subassunto |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário |
| `subject_id` | `UUID` | `FK -> subjects.id ON DELETE RESTRICT`, `NOT NULL` | Matéria raiz do ramo |
| `parent_id` | `UUID` | `FK -> topic_nodes.id ON DELETE RESTRICT`, `NULL` | Nó pai (`NULL` = 1º nível sob a matéria) |
| `name` | `TEXT` | `NOT NULL` | Nome de exibição |
| `normalized_name` | `TEXT` | `NOT NULL` | Nome normalizado |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | Arquivamento controlado |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

- **Constraints:**
  - `CHECK (id <> parent_id)` (bloqueia auto-referência)
  - `UNIQUE NULLS NOT DISTINCT (user_id, subject_id, parent_id, normalized_name)` (unicidade entre irmãos inclusive no nível raiz `parent_id IS NULL`, permitindo nós homônimos em caminhos diferentes!)

### 2.7. `topic_node_closure`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `ancestor_id` | `UUID` | `PK`, `FK -> topic_nodes.id ON DELETE CASCADE` | Nó ancestral (inclui auto-referência com `depth = 0`) |
| `descendant_id` | `UUID` | `PK`, `FK -> topic_nodes.id ON DELETE CASCADE` | Nó descendente |
| `depth` | `INTEGER` | `NOT NULL CHECK (>= 0)` | Distância em níveis (`0` = próprio nó, `1` = filho direto, etc.) |

### 2.8. `exam_questions`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador da questão |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário (redundância controlada para filtro direto e índice) |
| `exam_id` | `UUID` | `FK -> exams.id ON DELETE CASCADE`, `NOT NULL` | Prova à qual pertence |
| `question_number` | `INTEGER` | `NOT NULL CHECK (> 0)` | Número único na prova |
| `question_type` | `TEXT` | `NOT NULL CHECK IN ('MULTIPLE_CHOICE','TRUE_FALSE')` | Tipo de questão |
| `statement` | `TEXT` | `NULL` | Enunciado opcional (`NULL` quando ausente na importação) |
| `options_json` | `JSONB` | `NULL` | Lista configurável `[{ "key": "A", "text": "..." }]` (para `MULTIPLE_CHOICE`) |
| `answer_state` | `TEXT` | `NOT NULL CHECK IN ('ANSWERED','BLANK','MISSING')` | Estado explícito da resposta do candidato |
| `selected_answer` | `TEXT` | `NULL` | Valor marcado (`NOT NULL` somente quando `answer_state = 'ANSWERED'`) |
| `official_answer` | `TEXT` | `NULL` | Gabarito oficial (pode ser `NULL` se `is_void = true` ou pendente) |
| `is_void` | `BOOLEAN` | `NOT NULL DEFAULT false` | Questão anulada pela banca/prova |
| `void_custom_points` | `NUMERIC(8,4)` | `NULL` | Pontuação customizada quando `void_policy = 'CUSTOM_POINTS'` |
| `weight` | `NUMERIC(8,4)` | `NOT NULL DEFAULT 1.0 CHECK (> 0)` | Peso individual da questão |
| `additional_info` | `JSONB` | `NULL` | Comentário da IA, notas do candidato, tags de padrão de erro |
| `needs_review` | `BOOLEAN` | `NOT NULL DEFAULT false` | Sinalizador de incerteza ou revisão manual |
| `review_reason` | `TEXT` | `NULL` | Motivo da revisão/pendência |
| `data_source` | `TEXT` | `NOT NULL CHECK IN ('JSON_IMPORT','MANUAL_ENTRY','MANUAL_EDIT')` | Origem do registro |
| `import_batch_id` | `UUID` | `FK -> import_batches.id ON DELETE SET NULL`, `NULL` | Lote de importação de origem |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Controle de concorrência otimista |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

- **Constraints:**
  - `UNIQUE (exam_id, question_number)` (`BR-011`)
  - `CHECK ((answer_state = 'ANSWERED' AND selected_answer IS NOT NULL) OR (answer_state IN ('BLANK','MISSING') AND selected_answer IS NULL))` (`BR-002`)

### 2.9. `question_classifications`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador da associação |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Proprietário |
| `exam_question_id` | `UUID` | `FK -> exam_questions.id ON DELETE CASCADE`, `NOT NULL` | Questão |
| `subject_id` | `UUID` | `FK -> subjects.id ON DELETE RESTRICT`, `NOT NULL` | Matéria |
| `topic_node_id` | `UUID` | `FK -> topic_nodes.id ON DELETE RESTRICT`, `NULL` | Categoria final (`NULL` = classificada apenas em nível de matéria) |
| `is_primary` | `BOOLEAN` | `NOT NULL DEFAULT true` | Classificação principal no MVP |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | Metadados |

- **Constraints:**
  - `UNIQUE (exam_question_id) WHERE is_primary = true` (índice parcial garantindo 1 única classificação principal por questão no MVP)
  - `UNIQUE NULLS NOT DISTINCT (exam_question_id, subject_id, topic_node_id)` (evita associação duplicada exata)

### 2.10. `import_batches` e `import_items`
**`import_batches`:** `id (UUID PK)`, `user_id (FK -> users.id)`, `exam_id (FK -> exams.id ON DELETE SET NULL, NULL)`, `schema_version (TEXT NOT NULL)`, `source_hash (TEXT NOT NULL)`, `import_mode (TEXT CHECK IN ('CREATE_EXAM','UPDATE_EXISTING','APPEND'))`, `status (TEXT CHECK IN ('PREVIEWED','COMMITTED','FAILED','CANCELLED'))`, `raw_payload (JSONB NOT NULL)`, `summary_json (JSONB NULL)`, `error_log (JSONB NULL)`, `question_count (INTEGER NOT NULL DEFAULT 0)`, `created_at`, `committed_at`.

**`import_items`:** `id (UUID PK)`, `batch_id (FK -> import_batches.id ON DELETE CASCADE)`, `question_number (INTEGER NOT NULL)`, `validation_status (TEXT CHECK IN ('VALID','WARNING','ERROR'))`, `validation_messages (JSONB NULL)`, `raw_subject_name (TEXT NULL)`, `raw_topic_path (JSONB NULL)`, `resolved_subject_id (UUID NULL)`, `resolved_topic_node_id (UUID NULL)`, `resolution_action (TEXT CHECK IN ('MATCHED','MAPPED_EXISTING','CREATED_NEW','UNCLASSIFIED'))`, `exam_question_id (FK -> exam_questions.id ON DELETE SET NULL, NULL)`.

### 2.11. `audit_events`
| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK` | Identificador do evento |
| `user_id` | `UUID` | `FK -> users.id ON DELETE CASCADE`, `NOT NULL` | Usuário autor |
| `entity_type` | `TEXT` | `NOT NULL` | `'EXAM'`, `'QUESTION'`, `'SUBJECT'`, `'TOPIC_NODE'`, `'IMPORT_BATCH'` |
| `entity_id` | `UUID` | `NOT NULL` | ID da entidade afetada |
| `action` | `TEXT` | `NOT NULL` | `'UPDATE_KEY'`, `'UPDATE_ANSWER'`, `'TOGGLE_VOID'`, `'UPDATE_SCORING'`, `'RECLASSIFY'`, `'MOVE_NODE'`, `'MERGE_NODE'`, `'IMPORT_CORRECTED'`, `'DELETE_EXAM'` |
| `before_json` | `JSONB` | `NULL` | Snapshot anterior dos campos alterados |
| `after_json` | `JSONB` | `NULL` | Snapshot posterior dos campos alterados |
| `reason` | `TEXT` | `NULL` | Justificativa opcional do usuário |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Momento do evento |

---

## 3. Índices Recomendados para Performance

| Tabela | Índice | Tipo | Finalidade |
| --- | --- | --- | --- |
| `exams` | `(user_id, taken_at DESC)` | B-Tree | Histórico cronológico e evolução temporal |
| `exams` | `(user_id, board, contest_name)` | B-Tree | Filtros por banca e concurso |
| `exam_questions` | `(exam_id, question_number)` | Unique B-Tree | Unicidade e ordenação da prova |
| `exam_questions` | `(user_id, exam_id)` | B-Tree | Escopo rápido por usuário/prova |
| `exam_questions` | `to_tsvector('portuguese', coalesce(statement, ''))` | GIN | Busca textual em português nos enunciados |
| `topic_nodes` | `(user_id, subject_id, parent_id)` | B-Tree | Montagem rápida da árvore |
| `topic_nodes` | `(normalized_name gin_trgm_ops)` | GIN (`pg_trgm`) | Sugestão de categorias similares na prévia JSON e busca fuzzy |
| `topic_node_closure` | `(ancestor_id, depth, descendant_id)` e `(descendant_id, ancestor_id)` | B-Tree | Roll-up bottom-up e resolução de caminho completo |
| `question_classifications` | `(user_id, subject_id, topic_node_id, exam_question_id)` | B-Tree | Agregação analítica por matéria e assunto |
| `import_batches` | `(user_id, source_hash)` | B-Tree | Detecção instantânea de reimportação repetida |
| `audit_events` | `(user_id, entity_type, entity_id, created_at DESC)` | B-Tree | Linha do tempo de alterações por prova/questão |

---

## 4. Estratégia de Concorrência e Derivação de Métricas

- **Concorrência otimista:** `exams.version` e `exam_questions.version` são incrementados em toda mutação; atualizações simultâneas em duas abas detectam conflito (`409 Conflict`) em vez de sobrescrever silenciosamente.
- **Sem duplicidade de indicadores derivados no banco:** Conforme Seção 7.7, métricas derivadas (`acertos`, `aproveitamento`, `nota líquida`) **não são duplicadas em colunas desnormalizadas na v1**, evitando dessincronização após edições ou movimentações de taxonomia. As agregações rodam diretamente sobre os índices acima e `topic_node_closure`, mantendo simplicidade e exatidão 100% garantida.
