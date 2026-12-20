# Implementação do Módulo de Histórico, Comparação e Evolução — `HISTORY_IMPLEMENTATION.md`

Este documento detalha a arquitetura, regras matemáticas e estatísticas, integridade histórica, contratos de API e componentes implementados no **Marco 9**.

---

## 1. Visão Geral e Fronteiras Modulares

O módulo `src/modules/history/` implementa o acompanhamento longitudinal do candidato sem duplicar nenhuma fórmula do Motor de Avaliação (`src/modules/assessment/`):
- **`src/modules/history/errors.ts`**: `HistoryError` com códigos HTTP semânticos (`400`, `404`, `409`, `422`, `429`).
- **`src/modules/history/schemas.ts`**: Contratos Zod estritos para filtros combinados, períodos, ordenação, paginação (`page`, `pageSize`), comparação (`2` a `4` UUIDs únicos), atualização de metadados, arquivamento e exclusão protegida (`confirm: true`).
- **`src/modules/history/analytics-rules.ts`**: Núcleo puro (sem dependências de banco ou framework) contendo:
  - Cálculo separado de **diferença em pontos percentuais (`p.p.`)** vs **variação percentual relativa (`%`)**;
  - Janelas temporais determinísticas no fuso `America/Sao_Paulo`;
  - Classificação dos 4 estados visuais do histórico (`COMPLETED`, `IN_PROGRESS`, `INCOMPLETE`, `RESULT_UNAVAILABLE`);
  - Série cronológica de evolução e regra transparente de tendência;
  - Diagnóstico de dificuldades recorrentes e trajetória por conteúdo;
  - Comparação multi-prova (`2..4` avaliações) geral, por matéria e por assunto/subassunto em profundidade ilimitada.
- **`src/modules/history/service.ts`**: Orquestração com consultas em lote (zero N+1), escopo obrigatório anti-IDOR por `userId`, transações ACID com `pg_advisory_xact_lock` e auditoria em `audit_events`.

---

## 2. Estrutura do Histórico, Estados, Filtros, Ordenação e Paginação

### 2.1. Estados Visuais das Avaliações (`resolveHistoryVisualState`)
Nenhuma avaliação em rascunho ou com dados faltantes é apresentada como concluída:
- **`COMPLETED` (*Avaliação concluída*):** `exam.status` em `ANALYZED` ou `CORRECTED`, `validQuestions > 0` e `pendingCount === 0`.
- **`IN_PROGRESS` (*Avaliação em andamento*):** `exam.status === 'DRAFT'` com questões cadastradas aguardando conclusão.
- **`INCOMPLETE` (*Avaliação incompleta*):** `exam.status === 'INCOMPLETE'` ou presença de questões `PENDING` (`pendingCount > 0`).
- **`RESULT_UNAVAILABLE` (*Resultado indisponível*):** `totalQuestions === 0` ou `validQuestions === 0` (apenas questões anuladas/pendentes, resultando em denominador zero `BR-008`).

### 2.2. Filtros Combinados e Períodos
Todos os filtros afetam de maneira coerente a listagem paginada, a linha do tempo de evolução e o relatório de dificuldades recorrentes:
- Pesquisa textual (`q`) sobre nome da prova, concurso, banca e órgão;
- Períodos reais sobre `takenAt` no fuso `America/Sao_Paulo`: `ALL`, `LAST_7_DAYS`, `LAST_30_DAYS`, `LAST_90_DAYS`, `LAST_6_MONTHS`, `LAST_12_MONTHS` e `CUSTOM` (`dateFrom` / `dateTo`);
- Concurso (`contest`), Banca (`board`), Órgão (`institution`), Tipo (`originType`), Matéria (`subjectId`), Situação (`status`), faixa de aproveitamento (`minAccuracy`, `maxAccuracy`) e flag `includeArchived`.

### 2.3. Ordenação e Paginação no Backend
- Ordenações suportadas: `RECENT_FIRST`, `OLDEST_FIRST`, `ALPHABETICAL`, `HIGHEST_ACCURACY`, `LOWEST_ACCURACY`, `MOST_QUESTIONS` e `HIGHEST_SCORE`.
- Quando `sortBy = HIGHEST_SCORE` é aplicado sobre avaliações com regras ou pontuações máximas incompatíveis, o backend sinaliza `isScoreSortComparable = false`, ordena pela razão relativa à pontuação máxima de cada prova e emite `scoreSortNotice` explícito na interface (`BR-009`).
- Paginação executada no backend (`page >= 1`, `pageSize` entre `1` e `50`, padrão `10`).

---

## 3. Comparação entre Provas e Simulados (`BR-009`, `BR-021`)

- **Seleção:** `2` a `4` avaliações distintas pertencentes ao usuário autenticado.
- **Comparabilidade de Pontuação (`comparability`):**
  - Verifica assinatura da regra (`pointsPerCorrect`, `pointsPerWrong`, `pointsPerBlank`, `voidPolicy`, `allowNegativeScore`), assinatura de pesos (`exam_subject_weights` e pesos por questão), quantidade de questões e pontuação máxima possível.
  - Se houver qualquer divergência (`areRawScoresDirectlyComparable = false`), lista todas as razões em `incompatibilityReasons`, preserva as notas individuais contextualizadas (`nota / máx` + regra) e prioriza as métricas percentuais normalizadas (`Aproveitamento Geral %`, `Precisão nas Respondidas %`, `Taxa de Resposta %`). Nenhuma fórmula arbitrária de conversão de escala é inventada.
- **Comparação por Matéria, Assunto e Subassunto (Profundidade Ilimitada):**
  - O pareamento utiliza **exclusivamente os UUIDs estáveis** de `subjects` e `topic_nodes` (`BR-013`), preservando independência de nós homônimos em ramos distintos.
  - Consolidação bottom-up sem contagem dupla via `buildTaxonomyPerformanceRollup` (`BR-015`).
  - Conteúdos ausentes em uma das provas retornam `null` e renderizam **`—`** (nunca `0%`, `BR-021`).
  - Diferencia explicitamente **variação em pontos percentuais (`p.p.`)** de **variação percentual relativa (`% rel.`)**.
  - Sinaliza `isLowSample = true` (*Amostra reduzida*) quando o conteúdo apareceu em apenas 1 das avaliações comparadas ou soma `< 4` questões válidas.

---

## 4. Evolução Percentual e Dificuldades Recorrentes

### 4.1. Evolução Cronológica (`buildEvolutionSeries`)
- Ordenação cronológica real por `takenAt ASC, createdAt ASC`.
- Calcula `deltaAccuracyPpFromPrevious` (`p.p.`) e `relativeAccuracyChangePctFromPrevious` (`%`) em relação à avaliação válida imediatamente anterior.
- **Regra transparente de tendência (`EVOLUTION_TREND_RULES`):**
  - Exige no mínimo **`3` avaliações com questões válidas** (`MIN_VALID_EXAMS = 3`); abaixo disso retorna `INSUFFICIENT_DATA`.
  - Compara a média da metade inicial com a metade final da série válida: `>= +3,00 p.p.` → `IMPROVING`; `<= -3,00 p.p.` → `DECLINING`; dentro de `±3,00 p.p.` → `STABLE`.

### 4.2. Diagnóstico de Dificuldades Recorrentes (`analyzeRecurringDifficulties`)
Parâmetros transparentes documentados em `RECURRING_DIFFICULTY_RULES`:
- **Amostra mínima obrigatória:** `MIN_EXAMS_APPEARED = 2` avaliações distintas com questões válidas **e** `MIN_VALID_QUESTIONS = 4` questões válidas acumuladas. Qualquer conteúdo abaixo desse piso (ex.: 1 erro isolado em 1 única prova) recebe **`INSUFFICIENT_DATA`**, impedindo falsos diagnósticos.
- **Categorias diagnósticas:**
  - `RECURRING_DIFFICULTY`: amostra suficiente, aproveitamento consolidado `< 60,00%` **e** desempenho `< 60,00%` em `>= 2` avaliações distintas.
  - `ATTENTION`: amostra suficiente e aproveitamento `< 75,00%` (ou pelo menos 1 avaliação `< 60,00%`), quando não enquadrado em dificuldade recorrente.
  - `SATISFACTORY`: amostra suficiente, aproveitamento `>= 75,00%` e `0` avaliações abaixo de `60,00%`.
- **Trajetória (`trajectory`):** `PERSISTENT_DIFFICULTY`, `IMPROVED` (`+10 p.p.` atingindo `>= 70%`), `REGRESSED` (`-10 p.p.` caindo para `< 60%`), `STABLE_OR_MIXED` ou `INSUFFICIENT_DATA`.

---

## 5. Integridade Histórica, Gerenciamento Seguro e Migrations

### 5.1. Migration Aditiva (`drizzle/0004_productive_ser_duncan.sql`)
- `exams`: colunas opcionais `institution` (`text`), `exam_year` (`integer` com `CHECK 1980..2100`), `archived_at` (`timestamptz`) e índice composto `exams_user_archived_taken_idx (user_id, archived_at, taken_at)`.
- `exam_evaluations`: coluna `details_snapshot_json` (`jsonb`) armazenando o estado por questão e o caminho taxonômico vigente no exato momento da avaliação.

### 5.2. Preservação Contra Alterações Silenciosas
- A tabela `exam_evaluations` opera em modelo **append-only** durante a vida da avaliação: retificações controladas de gabarito oficial ou anulação posterior (`PATCH /api/exams/[examId]/questions/[questionId]/official`), mudanças de regra de pontuação ou edições de resposta pós-avaliação **nunca sobrescrevem** snapshots anteriores; elas gravam evento em `audit_events`, marcam a prova como `CORRECTED` e acrescentam um novo snapshot versionado com hash SHA-256 atualizado do gabarito.
- Renomeações ou movimentações na taxonomia mantêm vínculo íntegro via UUID estável em `question_classifications`, enquanto cada snapshot preserva `fullPathAtEvaluation`.

### 5.3. Separação entre Prova Cadastrada e Avaliação Pessoal (§13.3)
O gerenciamento oferece 4 operações distintas e protegidas:
1. **Editar metadados** (`PATCH /api/history/[examId]`): atualiza identificação sem adulterar snapshots passados.
2. **Arquivar / Restaurar** (`PATCH /api/history/[examId]` com `{ archived: boolean }`): oculta/restaura da visão ativa sem perda de dados.
3. **Limpar tentativa / avaliação pessoal** (`POST /api/history/[examId]/reset-evaluation`): remove apenas as respostas marcadas pelo usuário e os snapshots da tentativa, retornando a prova a `DRAFT`/`INCOMPLETE` e **preservando integralmente a prova cadastrada, suas questões, o gabarito oficial e a taxonomia**.
4. **Excluir prova** (`DELETE /api/history/[examId]` com `{ confirm: true }`): exige confirmação explícita, valida propriedade (`userId`), registra `DELETE_EXAM` em `audit_events` e preserva 100% da árvore de taxonomia compartilhada (`subjects` e `topic_nodes`).

---

## 6. Endpoints Protegidos

Todos os endpoints exigem `requireApiUser()`, aplicam validação Zod e retornam `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`:
- `GET /api/history` — Listagem filtrada/paginada + série de evolução + dificuldades recorrentes.
- `GET /api/history/compare?ids=...` — Comparação entre `2` e `4` avaliações do usuário.
- `GET /api/history/[examId]` — Detalhamento individual completo + snapshots imutáveis + trilha de auditoria.
- `PATCH /api/history/[examId]` — Edição controlada de metadados e arquivamento/restauração.
- `POST /api/history/[examId]/reset-evaluation` — Limpeza da tentativa pessoal preservando a prova cadastrada.
- `DELETE /api/history/[examId]` — Exclusão protegida de registro próprio.
- `PATCH /api/exams/[examId]/questions/[questionId]/official` — Retificação controlada de gabarito oficial ou anulação posterior.

---

## 7. Registro de Evolução Futura (Fora do Escopo do Marco 9)

Conforme especificação do produto, a funcionalidade futura **Simulador de Nota de Corte, Classificação e Cenários de Convocação** foi documentada separadamente em [FUTURE_BACKLOG_CUTOFF_SIMULATOR.md](file:///c:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations/docs/product/FUTURE_BACKLOG_CUTOFF_SIMULATOR.md), sem antecipar código, tabelas ou estimativas no MVP.
