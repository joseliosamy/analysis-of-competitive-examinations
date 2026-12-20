# Auditoria de Banco de Dados — `DATABASE_REVIEW.md`

## 1. Estado Atual da Persistência

A inspeção do repositório confirmou que **não há nenhuma camada de persistência implementada**:

- **Banco conectado:** Nenhum.
- **ORM / Query Builder:** Nenhum.
- **Tabelas, colunas, índices, constraints, migrations e seeds:** Inexistentes (`0` arquivos).
- **Variáveis de conexão (`.env` / `.env.example`):** Inexistentes.
- **Ações sobre banco real:** Nenhuma operação foi executada (nenhum banco configurado).

---

## 2. Validação da Escolha: Neon PostgreSQL

A proposta de utilizar **Neon PostgreSQL** é **tecnicamente confirmada como a escolha ideal** para o produto, porque os requisitos centrais dependem diretamente de recursos nativos do PostgreSQL:

1. **Árvore de taxonomia com profundidade arbitrária:** CTEs recursivas (`WITH RECURSIVE`), extensão `ltree` e triggers/constraints relacionais.
2. **Integridade transacional (ACID):** Importação de provas com 100–200 questões, criação sob demanda de nós de taxonomia e persistência de respostas devem ocorrer de forma atômica (tudo ou nada).
3. **Consultas analíticas ricas:** `COUNT(*) FILTER (WHERE status = 'CORRECT')`, médias ponderadas, window functions para evolução temporal e comparações entre simulados.
4. **Busca textual em português:** Índices GIN com `to_tsvector('portuguese', ...)` e `pg_trgm` para busca no banco de questões e detecção de assuntos similares.

---

## 3. Cobertura das 12 Entidades Exigidas pelo Produto

A tabela abaixo mapeia o suporte necessário no modelo relacional a ser criado no Marco 1/2 (todas atualmente **Inexistentes**):

| # | Requisito do Produto | Entidade(s) Recomendada(s) | Decisões Críticas de Modelagem |
| --- | --- | --- | --- |
| 1 | Usuários | `users`, `sessions`, `accounts` | UUIDv7/UUIDv4 como PK; isolamento rigoroso por `user_id` em todas as tabelas de domínio |
| 2 | Provas / Simulados | `exams` | Título, banca (`board`), órgão (`institution`), cargo, ano, data de realização (`taken_at`), tipo (`OFFICIAL_EXAM` / `SIMULATED`), JSONB ou colunas explícitas para `scoring_config` |
| 3 | Questões | `questions` | `exam_id`, `question_number` (único por prova: `UNIQUE(exam_id, question_number)`), tipo (`MULTIPLE_CHOICE` / `TRUE_FALSE`), enunciado (`statement`), alternativas (`question_options` ou JSONB validado), comentário/explicação da IA, peso (`weight`) |
| 4 | Respostas marcadas | `user_attempts` / colunas em `questions` ou `exam_attempts` | Separar **questão da prova** (`questions`) da **tentativa/resposta do candidato** (`exam_attempts` + `question_responses`) permite refazer o mesmo simulado no futuro e rastrear evolução na mesma prova |
| 5 | Gabaritos oficiais | `official_answer` em `questions` | Suporte a alteração posterior de gabarito (preliminar → definitivo) com recálculo automático da pontuação |
| 6 | Questões anuladas | `is_annulled` + `annulment_policy` | Distinguir `is_annulled = true` do `official_answer` original; política por prova (`AWARD_ALL` vs `EXCLUDE_FROM_TOTAL`) |
| 7 | Matérias | Raiz em `taxonomy_nodes` (`parent_id IS NULL`) **ou** tabela `subjects` + `taxonomy_nodes` | **Recomendação:** Tabela dedicada `subjects` (`id`, `user_id`, `name`, `normalized_name`, `color`, `icon`) vinculada a `taxonomy_nodes` (`subject_id`, `parent_id`). Facilita pesos por matéria na prova e navegação principal sem perder profundidade ilimitada abaixo da matéria |
| 8 | Assuntos hierárquicos | `taxonomy_nodes` (+ `taxonomy_closure` opcional) | Profundidade ilimitada via autorrelacionamento `parent_id` + tabela de fechamento ou `ltree` (análise detalhada na Seção 4) |
| 9 | Classificações de questões | `question_taxonomy_nodes` (N:N) | Uma questão de concurso frequentemente cobra mais de um assunto (interdisciplinaridade ou dois subassuntos). Relação N:N (`question_id`, `taxonomy_node_id`, `is_primary`) evita rigidez de 1:N |
| 10 | Importações JSON | `import_batches` | Armazena `schema_version`, `source_hash` (SHA-256 para idempotência contra reimportação acidental), `raw_payload` (JSONB), `status` (`PREVIEW`, `COMMITTED`, `FAILED`), `summary_json`, `error_log`, `created_at` |
| 11 | Histórico de alterações | `audit_logs` | Registra edições de gabarito, anulações, movimentação/mesclagem de assuntos e exclusões (`entity_type`, `entity_id`, `action`, `before_json`, `after_json`, `actor_user_id`, `created_at`) |
| 12 | Indicadores de desempenho | Queries agregadas + snapshots/cache (`exam_attempt_summaries`) | Armazenar resumo calculado da tentativa (`correct_count`, `wrong_count`, `blank_count`, `annulled_count`, `net_score`, `max_score`, `accuracy_pct`) recalculado em transação a cada alteração de resposta/gabarito; agregações por taxonomia calculadas via SQL otimizado |

---

## 4. Modelagem da Hierarquia Dinâmica (Profundidade Variável)

O requisito mais crítico de banco de dados é suportar árvores de conhecimento sem limite fixo de profundidade (3, 5, 10+ níveis) com agregação bottom-up precisa.

### 4.1. Comparativo das Estratégias no PostgreSQL

| Estratégia | Leitura de Subárvore / Roll-up | Escrita / Mover Subárvore | Integridade Referencial | Complexidade | Recomendação |
| --- | --- | --- | --- | --- | --- |
| **Adjacency List (`parent_id`) + `WITH RECURSIVE`** | Boa até dezenas de milhares de nós com índices adequados | Muito simples (`UPDATE parent_id`) | FK nativa no PostgreSQL | Baixa | Ótima base canônica |
| **Materialized Path (`ltree`)** | Excelente com índice GiST (`<@`) | Requer atualizar `path` de toda a subárvore em transação | Precisa de `parent_id` em paralelo para FK real | Média | Forte candidata complementar |
| **Closure Table (`taxonomy_closure`)** | Excelentíssima (`JOIN` simples sem recursão, `depth` pronto) | Moderada (recalcula caminhos da subárvore em transação) | FKs reais (`ancestor_id`, `descendant_id`) | Média | **Melhor equilíbrio analítico em escala** |

### 4.2. Recomendação Arquitetural: Modelo Híbrido `parent_id` + Closure Table (ou `WITH RECURSIVE` no MVP evoluindo para Closure Table)

- **Fonte da verdade:** `taxonomy_nodes` com `id`, `user_id`, `subject_id`, `parent_id REFERENCES taxonomy_nodes(id) ON DELETE RESTRICT`, `name`, `normalized_name`, `slug`.
- **No MVP imediato:** `parent_id` + índices otimizados + CTEs recursivas já resolvem com excelente desempenho para milhares de assuntos por usuário.
- **Para máxima velocidade de roll-up e filtros no banco de questões:** Manter tabela `taxonomy_closure(ancestor_id, descendant_id, depth)` sincronizada na mesma transação de criação/movimentação de nó (ou triggers). Com a Closure Table, consolidar todos os acertos/erros de um assunto e de **todos os seus descendentes** vira um único `JOIN` sem recursão.

### 4.3. Controles Obrigatórios de Integridade na Árvore

1. **Identificação inequívoca e prevenção de duplicidade entre irmãos:**
   - No PostgreSQL, `UNIQUE(subject_id, parent_id, normalized_name)` **não bloqueia duplicatas quando `parent_id IS NULL`** (em versões/configurações padrão `NULL != NULL`).
   - **Solução:** Usar `UNIQUE NULLS NOT DISTINCT (user_id, subject_id, parent_id, normalized_name)` (disponível no PostgreSQL 15+, suportado pelo Neon) ou dois índices parciais (`WHERE parent_id IS NULL` e `WHERE parent_id IS NOT NULL`).
2. **Prevenção de ciclos:**
   - Constraint simples `CHECK (id <> parent_id)` impede auto-referência direta.
   - Antes de qualquer `UPDATE parent_id`, executar verificação transacional (e/ou trigger `BEFORE INSERT OR UPDATE`) via `WITH RECURSIVE` confirmando que o novo `parent_id` não é descendente do nó movido, além de garantir que `parent.subject_id = child.subject_id` e `parent.user_id = child.user_id`.
3. **Movimentação entre categorias:**
   - Permitir mover um nó (e sua subárvore) para outro pai dentro da mesma matéria (ou outra matéria, atualizando `subject_id` de toda a subárvore em transação) sem perder o vínculo das questões associadas.
4. **Exclusão de nós com descendentes ou questões:**
   - Nunca usar `ON DELETE CASCADE` silencioso em `parent_id`! A exclusão acidental de um assunto pai destruiria classificações históricas.
   - Usar `ON DELETE RESTRICT` e expor na UI três fluxos explícitos: **(a) Mesclar (Merge)** o nó/subárvore em outro nó existente (vital para deduplicar nomes vindos da IA), **(b) Reatribuir** filhos e questões ao nó pai, ou **(c) Arquivar (`archived_at`)**.
5. **Prevenção de dupla contagem no Roll-up:**
   - Se uma mesma questão estiver classificada em dois subassuntos irmãos (ex.: *Salário-família → Requisitos* e *Salário-família → Valor e pagamento*), ao consolidar no ancestral *Salário-família* ou *Direito Previdenciário*, a query **deve deduplicar por `question_id` (`COUNT(DISTINCT question_id)`)** para que 1 questão nunca conte como 2 acertos ou 2 erros no nível superior.

---

## 5. Índices e Estratégia de Transações Recomendados

- **Índices essenciais:**
  - `taxonomy_nodes(user_id, subject_id, parent_id)`
  - `taxonomy_nodes(user_id, normalized_name)` + índice GIN `pg_trgm` para detecção de duplicidade semântica
  - `questions(exam_id, question_number)` (UNIQUE)
  - `question_responses(attempt_id, status)`
  - `question_taxonomy_nodes(taxonomy_node_id, question_id)` e `(question_id, taxonomy_node_id)`
  - `exams(user_id, taken_at DESC)` para histórico e evolução temporal
  - `import_batches(user_id, source_hash)` para alerta de importação duplicada
- **Transações:** Toda operação de `commitImport`, `recalculateExamScore`, `mergeTaxonomyNodes` e `moveTaxonomyNode` deve rodar dentro de uma transação explícita (`db.transaction(async (tx) => ...)`), usando o pool WebSocket/TCP do Neon.
