# Implementação de Importação JSON e Prompt Mestre (Marco 6)

**Data:** 2026-12-20  
**Branch de entrega:** `feat/json-import`  
**Referências:** `docs/product/PRD.md`, `docs/product/BUSINESS_RULES.md` (`BR-001`–`BR-003`, `BR-017`–`BR-019`, `BR-023`–`BR-024`), `docs/architecture/IMPORT_ARCHITECTURE.md`, `docs/architecture/API_CONTRACTS.md`, `docs/architecture/TAXONOMY_IMPLEMENTATION.md`.

---

## 1. Contrato JSON Oficial (`schema_version: "1.0"`)

Definido em [`src/modules/imports/contract.ts`](../../src/modules/imports/contract.ts) com validação estrita via Zod (`.strict()`).

### 1.1. Limites Operacionais e de Segurança
- **Versão suportada:** `schema_version: "1.0"` (compatível com Prompt Mestre `v1.0.0`).
- **Tamanho máximo do payload/arquivo:** `2 MB` (`MAX_IMPORT_PAYLOAD_BYTES = 2_097_152`).
- **Limite de questões por lote:** `300` (`MAX_QUESTIONS_PER_BATCH`).
- **Profundidade máxima por caminho taxonômico:** `20` níveis (`MAX_TOPIC_PATH_DEPTH`, alinhado ao Marco 5).
- **Alternativas por questão:** `2` a `10` para `MULTIPLE_CHOICE` (não fixado em 5); `TRUE` / `FALSE` para `TRUE_FALSE`.

### 1.2. Estrutura de Campos

| Bloco | Obrigatórios | Opcionais |
| --- | --- | --- |
| Raiz | `schema_version`, `exam`, `questions[]` | `prompt_version`, `source` |
| `source` | — | `origin`, `exam_code`, `source_reference`, `extraction_notes` |
| `exam` | `title`, `origin_type`, `evaluation_mode` | `contest`, `institution`, `board`, `year`, `taken_at` (`YYYY-MM-DD`), `expected_question_count`, `description`, `scoring_rule` |
| `questions[i]` | `question_number`, `question_type`, `statement`, `official_answer` | `source_id`, `complementary_content`, `page_reference`, `has_images`, `image_notes`, `options`, `user_attempt`, `weight`, `void_custom_points`, `classification`, `comment`, `uncertainty` |
| `official_answer` | `status` (`DEFINED \| MISSING \| VOID \| REVIEW_REQUIRED`) | `value`, `notes` |
| `user_attempt` | `answer_state` (`ANSWERED \| BLANK \| MISSING`) | `selected_answer` (obrigatório apenas quando `ANSWERED`; estritamente `null` em `BLANK` e `MISSING`) |
| `classification` | — | `subject`, `topic_path[]` (profundidade variável), `confidence`, `notes` |

### 1.3. Separação Conceitual Obrigatória
- **`official_answer` ≠ `user_attempt`:** Gabarito oficial jamais se mistura com resposta pessoal do candidato.
- **`BLANK` ≠ `MISSING` (`BR-001`, `BR-002`):** Ausência de resposta pessoal é registrada como `MISSING` (`selected_answer: null`), nunca como questão em branco (`BLANK`).
- **Sem pré-cálculo da IA (`BR-003`):** Campos como `is_correct`, `score`, `points_obtained` ou `result` são rejeitados/sinalizados; o cálculo oficial pertence exclusivamente ao Motor de Avaliação do Marco 7.

---

## 2. Prompt Mestre (`v1.0.0`)

Implementado em [`src/modules/imports/master-prompt.ts`](../../src/modules/imports/master-prompt.ts) e disponibilizado na aba **Prompt Mestre & Exemplos** de `/imports`:
- Injeta automaticamente a árvore ativa da taxonomia real do usuário (`formatTaxonomyForPrompt`) para orientar a IA externa (ChatGPT, Gemini, etc.) sem jamais inventar UUIDs de banco.
- Inclui instruções explícitas de preservação integral de enunciados, separação entre gabarito oficial e resposta do candidato, sinalização de anuladas/ausentes/incertezas e saída JSON pura sem blocos Markdown.
- Oferece botão funcional de cópia (`navigator.clipboard.writeText` com fallback seguro) e exemplos oficiais válidos e inválidos carregáveis diretamente no importador.
- **Zero integração direta com APIs de IA (`BR-024`).**

---

## 3. Pipeline Compartilhado de Validação em 9 Camadas

Tanto o envio de arquivo `.json` (`multipart/form-data`) quanto a colagem direta (`application/json`) passam pelo mesmo pipeline em [`src/modules/imports/validator.ts`](../../src/modules/imports/validator.ts):

1. **Sintaxe & Payload:** não vazio, `<= 2 MB`, UTF-8 válido, `JSON.parse` seguro e bloqueio de chaves de *prototype pollution* (`__proto__`, `constructor`, `prototype`).
2. **Esquema Raiz & Versão:** `schema_version = "1.0"`, `questions` não vazio e `<= 300`.
3. **Campos & Segurança:** validação Zod estrita + bloqueio de `<script>`/`javascript:`/manipuladores inline contra XSS.
4. **Respostas (`user_attempt`):** coerência entre `answer_state` e `selected_answer`.
5. **Numeração:** `question_number` inteiro positivo + aviso de divergência face a `expected_question_count`.
6. **Duplicidades:** bloqueio de `question_number` ou `source_id` repetidos no lote + cálculo de `sourceHash` (SHA-256 canônico) para detecção de reenvio exato e prova semelhante.
7. **Integração com Taxonomia (Marco 5):** resolução em lote pelo caminho hierárquico normalizado completo sem confundir homônimos de ramos diferentes; caminhos não encontrados geram pendências explícitas com sugestões.
8. **Regras de Prova:** validação de `scoring_rule`, `void_policy` e compatibilidade com `evaluation_mode`.
9. **Consistência de Gabarito:** validação de `official_answer.value` contra as alternativas reais da questão (`MULTIPLE_CHOICE` ou `TRUE`/`FALSE`), marcação de `VOID` (`isVoid = true`) e `MISSING`/`REVIEW_REQUIRED` (`needsReview = true`).

---

## 4. Persistência Transacional, Idempotência e Rastreabilidade

Implementados em [`src/modules/imports/service.ts`](../../src/modules/imports/service.ts) sobre a migration aditiva [`drizzle/0002_groovy_odin.sql`](../../drizzle/0002_groovy_odin.sql) (`import_batches.prompt_version`, `input_method`, `file_name`):

- **Pré-visualização obrigatória:** `previewImport` grava o lote em `import_batches` com `status = 'PREVIEWED'` e os itens em `import_items`; nada é gravado em `exams` ou `exam_questions` antes da confirmação.
- **Resolução explícita de categorias desconhecidas:** o usuário decide para cada caminho desconhecido entre `MAP_EXISTING` (vincular a categoria existente), `CREATE_CATEGORY` (criar ramo respeitando exatamente as regras de normalização, profundidade e `topic_node_closure` do Marco 5) ou `LEAVE_UNCLASSIFIED`.
- **Idempotência atômica:** `commitImport` adquire `pg_advisory_xact_lock(hashtext(userId))` e reivindica o lote via `UPDATE import_batches SET status = 'COMMITTING' WHERE id = :id AND user_id = :userId AND status = 'PREVIEWED' RETURNING *`. Duplos cliques ou requisições concorrentes são rejeitados com `409 ALREADY_COMMITTED / CONFLICT`.
- **Revalidação na confirmação:** o payload, eventuais overrides de metadados e os vínculos de taxonomia são revalidados dentro da transação contra a árvore viva.
- **Atomicidade e Rollback:** qualquer erro inesperado reverte toda a transação (zero provas, questões ou categorias parciais) e registra `status = 'FAILED'` no lote.
- **Segurança & Rate Limiting:** todas as rotas `/api/imports/*` exigem sessão (`requireApiUser`), filtram por `userId` (anti-IDOR), retornam `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`, e aplicam rate limiting (`30 req/min` em `/preview`, `20 req/min` em `/commit`).

---

## 5. Endpoints Implementados (`/api/imports/*`)

| Endpoint | Método | Finalidade |
| --- | --- | --- |
| `/api/imports/preview` | `POST` | Recebe `.json` (`multipart/form-data`) ou colagem (`application/json`), valida em 9 camadas e gera lote `PREVIEWED` |
| `/api/imports/commit` | `POST` | Confirma lote `PREVIEWED` com resoluções de taxonomia em transação ACID idempotente |
| `/api/imports/[batchId]/cancel` | `POST` | Cancela lote `PREVIEWED` sem alterar tabelas de domínio |
| `/api/imports/history` | `GET` | Lista histórico de importações do usuário autenticado |
| `/api/imports/[batchId]` | `GET` | Retorna relatório detalhado (hash, status, itens e resoluções) do lote |

---

## 6. Testes e Evidências Visuais

- **Unitários (`tests/unit/import-validator.test.ts`):** exemplos oficiais válidos/inválidos, JSON vazio/malformado, versão incompatível, >300 questões, gabarito fora das opções, `BLANK` com valor, XSS, homônimos em ramos distintos e geração do Prompt Mestre.
- **Integração (`tests/integration/imports.test.ts`):** fluxo completo (prévia, resoluções `MATCHED`/`CREATE_CATEGORY`/`MAP_EXISTING`/`LEAVE_UNCLASSIFIED`, persistência preservando UUIDs da taxonomia, histórico e relatório), duplicidade por `sourceHash`, cancelamento, concorrência/idempotência em duplo clique, rollback transacional completo e isolamento multi-tenant (Usuário A vs Usuário B).
- **E2E (`tests/e2e/imports.spec.ts`):** bloqueio anônimo (`302` / `401`), cópia do Prompt Mestre, exemplo inválido bloqueado, colagem válida com resolução de categoria, upload de arquivo `.json` e relatório no histórico em `1440px`, `768px` e `390px`.
- **Evidências visuais (Playwright Chromium, zero overflow, zero erros de console/rede):**
  - Prompt Mestre (`1440×900`): [`imports-prompt-desktop-1440.png`](../audit/evidence/marco-6/imports-prompt-desktop-1440.png)
  - Pré-visualização (`1440×900`): [`imports-preview-desktop-1440.png`](../audit/evidence/marco-6/imports-preview-desktop-1440.png)
  - Pré-visualização Tablet (`768×1024`): [`imports-preview-tablet-768.png`](../audit/evidence/marco-6/imports-preview-tablet-768.png)
  - Pré-visualização Mobile (`390×844`): [`imports-preview-mobile-390.png`](../audit/evidence/marco-6/imports-preview-mobile-390.png)

---

## 7. Fronteira de Escopo

Conforme o Plano Mestre v3.0, **não** foram antecipados neste marco:
- Motor de avaliação, comparação com respostas do candidato e cálculo de pontuação (**Marco 7**).
- Dashboard analítico, gráficos por matéria/assunto e comparação histórica (**Marcos 8–9**).
