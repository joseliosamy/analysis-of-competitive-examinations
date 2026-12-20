# Implementação do Motor de Avaliação e Cálculo de Desempenho (Marco 7)

**Data:** 2026-12-20  
**Branch de entrega:** `feat/assessment-engine`  
**Referências:** `docs/product/PRD.md`, `docs/product/BUSINESS_RULES.md` (`BR-001`–`BR-011`, `BR-015`–`BR-016`, `BR-020`, `BR-023`, `TC-MATH-01`–`TC-MATH-08`), `docs/architecture/ASSESSMENT_ENGINE_ARCHITECTURE.md`, `docs/architecture/ADR.md` (`ADR-007`), `docs/architecture/IMPORT_IMPLEMENTATION.md`, `docs/architecture/TAXONOMY_IMPLEMENTATION.md`.

---

## 1. Princípio Arquitetural e Separação de Responsabilidades

O cálculo de desempenho é **100% exclusivo do backend**, puro e determinístico (`ASSESSMENT_ENGINE_VERSION = "1.0.0"`), sem qualquer dependência de React, Next.js ou banco de dados no núcleo matemático:

| Camada / Arquivo | Responsabilidade |
| --- | --- |
| [`src/modules/assessment/decimal.ts`](../../src/modules/assessment/decimal.ts) | Aritmética decimal exata em ponto fixo (`BigInt`: escala `10^4` para `NUMERIC(8,4)` e `10^12` para produtos intermediários sem deriva IEEE-754) e cálculo de percentual retornando `null` em denominador zero (`BR-008`). |
| [`src/modules/assessment/engine.ts`](../../src/modules/assessment/engine.ts) | Classificação determinística (`BR-004`) nos 5 estados canônicos (`CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`), normalização `MULTIPLE_CHOICE` / `TRUE_FALSE` (`Certo`/`C` → `TRUE`, `Errado`/`E` → `FALSE`), aplicação das regras de pontuação (`BR-005`–`BR-006`) e cálculo do `AssessmentSummary` (`BR-007`). |
| [`src/modules/assessment/rollup.ts`](../../src/modules/assessment/rollup.ts) | Consolidação hierárquica bottom-up pela taxonomia real de profundidade variável (`BR-015`) com `Set` deduplicado (zero contagem dupla) e isolamento explícito de questões não classificadas (`BR-016`). |
| [`src/modules/assessment/schemas.ts`](../../src/modules/assessment/schemas.ts) | Contratos Zod `.strict()` impedindo o cliente de enviar campos de pontuação ou estados inconsistentes. |
| [`src/modules/assessment/service.ts`](../../src/modules/assessment/service.ts) | Orquestração transacional ACID (`withTransaction` + `pg_advisory_xact_lock`), controle otimista de concorrência (`expectedVersion`), auditoria (`audit_events`) e persistência de snapshots reproduzíveis em `exam_evaluations`. |

---

## 2. Estados de Resposta e Precedência de Avaliação (`BR-001`–`BR-004`)

Gabarito oficial (`official_answer`) e resposta do candidato (`answer_state`, `selected_answer`) permanecem **estritamente separados** no banco e nunca se sobrescrevem:

| Ordem | Condição | Outcome | Entra em $N_v$? | Entra em $N_r$? | Pontuação |
| --- | --- | --- | --- | --- | --- |
| 1 | `is_void === true` | `VOID` | Não | Não | `EXCLUDE_FROM_TOTAL`: `0` / `AWARD_ALL`: $+p_c \cdot w_{\text{efetivo}}$ / `CUSTOM_POINTS`: `void_custom_points` |
| 2 | Gabarito ausente/inválido, `answer_state === 'MISSING'` ou resposta fora das alternativas | `PENDING` | Não | Não | `0` (sinalizada com motivo explícito) |
| 3 | `answer_state === 'BLANK'` (declaração explícita) | `BLANK` | Sim | Não | $+p_b \cdot w_{\text{efetivo}}$ |
| 4 | `normalize(selected) === normalize(official)` | `CORRECT` | Sim | Sim | $+p_c \cdot w_{\text{efetivo}}$ |
| 5 | `normalize(selected) !== normalize(official)` | `INCORRECT` | Sim | Sim | $+p_w \cdot w_{\text{efetivo}}$ |

> **Regra crítica (`BR-002`):** Concluir a avaliação (`POST /api/exams/[examId]/evaluate`) **jamais** converte respostas `MISSING` (não informadas) em `BLANK` (em branco).

---

## 3. Fórmulas, Pesos e Precisão Decimal (`BR-005`–`BR-008`)

- **Peso efetivo:** $w_{\text{efetivo}} = w_{\text{questão}} \times w_{\text{matéria}}$ (escala exata `10^8`).
- **Produto interno:** $(p \text{ [}10^4\text{]}) \times (w_{\text{efetivo}} \text{ [}10^8\text{]}) = \text{pontos [}10^{12}\text{]}$, somado integralmente em `BigInt` sem arredondamento intermediário.
- **Arredondamento:** *half-away-from-zero* apenas na saída (`2` casas para exibição, `4` casas em `*Exact`).
- **Pontuação líquida:** respeita `allowNegativeScore` (quando `false`, aplica piso `0,00` preservando `rawNetScore`).
- **Percentuais (`null` quando denominador `0`):**
  - Aproveitamento Geral: $N_c / N_v \times 100$
  - Precisão nas Respondidas: $N_c / (N_c + N_w) \times 100$
  - Taxa de Resposta: $(N_c + N_w) / N_v \times 100$
- Na interface, valores `null` são sempre renderizados como **`—`** (`N/A`), nunca `NaN`, `Infinity` ou `0%`.

---

## 4. Persistência e Reprodutibilidade (`exam_evaluations`)

Migration puramente aditiva [`drizzle/0003_married_husk.sql`](../../drizzle/0003_married_husk.sql):
- Cria a tabela `exam_evaluations` com `engine_version`, `exam_version`, `trigger_reason` (`CONCLUDE_EVALUATION`, `CONTROLLED_REEVALUATION`, `ANSWER_UPDATED_AFTER_EVALUATION`, `SCORING_RULE_UPDATED`), `official_answers_hash` (SHA-256 canônico do gabarito/pesos/anulações), `scoring_snapshot_json`, `summary_json` e `evaluated_at`.
- Alterar uma resposta ou regra de pontuação em prova já avaliada (`ANALYZED`/`CORRECTED`) atualiza o status para `CORRECTED` (`BR-020`), grava trilha em `audit_events` e registra um novo snapshot imutável preservando os anteriores.

---

## 5. Contratos de API Protegidos (`/api/exams/*`)

Todas as rotas exigem sessão válida (`requireApiUser`), filtram estritamente por `userId` (anti-IDOR), aplicam rate limiting e retornam `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`:

| Endpoint | Método | Finalidade |
| --- | --- | --- |
| `/api/exams` | `GET` | Lista provas do usuário com resumo calculado pelo motor |
| `/api/exams/[examId]` | `GET` | Detalhe completo: prova, questões, resultados, hash do gabarito, último snapshot e roll-up taxonômico |
| `/api/exams/[examId]/questions/[questionId]/answer` | `PATCH` | Registra/edita/marca em branco/limpa resposta do usuário (com `expectedVersion` otimista) e recalcula |
| `/api/exams/[examId]/evaluate` | `POST` | Conclui ou reavalia a prova gravando snapshot reproduzível em `exam_evaluations` |
| `/api/exams/[examId]/scoring` | `PATCH` | Atualiza regras de pontuação (validação estrita no servidor) e recalcula controladamente |

---

## 6. Interface (`/exams` e `/exams/[examId]`)

- **Listagem ([`exams-list-view.tsx`](../../src/components/exams/exams-list-view.tsx)):** busca, filtro por estado (`DRAFT`, `INCOMPLETE`, `ANALYZED`, `CORRECTED`), resumo de acertos/erros/brancos, aproveitamento e pontuação líquida.
- **Resolução e Resultado ([`exam-assessment-workspace.tsx`](../../src/components/exams/exam-assessment-workspace.tsx)):** 4 abas integradas:
  1. *Resolução e Respostas:* mapa de progresso por questão, seleção de alternativas, botão explícito *"Deixar em branco"*, *"Limpar resposta (Não informada)"*, confirmação somente após retorno do servidor.
  2. *Resultado Geral:* KPIs de pontuação líquida/bruta, aproveitamento, precisão, distribuição e conferência questão a questão + rodapé de reprodutibilidade (versão do motor, hash do gabarito e último snapshot).
  3. *Por Matéria e Assunto ([`taxonomy-performance-tree.tsx`](../../src/components/exams/taxonomy-performance-tree.tsx)):* árvore expansível de profundidade variável sem contagem dupla + bloco isolado *"Sem Classificação Taxonômica"*.
  4. *Regras de Pontuação:* edição controlada de $+p_c$, $p_w$, $p_b$, política de anuladas e permissão de nota negativa.

---

## 7. Testes e Evidências Visuais

- **Unitários ([`tests/unit/assessment-engine.test.ts`](../../tests/unit/assessment-engine.test.ts)):** cobre integralmente `TC-MATH-01` a `TC-MATH-08` (incluindo `4A/4B/4C`), piso zero, precisão decimal `BigInt`, pesos combinados, normalização Certo/Errado, validação de regras e roll-up de 5 níveis sem dupla contagem.
- **Integração e Segurança ([`tests/integration/assessment.test.ts`](../../tests/integration/assessment.test.ts)):** fluxo ponta a ponta com prova importada do Marco 6, bloqueio de alternativa inválida (`422`), bloqueio de payload com `awardedPoints` (`422`), conflito otimista (`409 VERSION_CONFLICT`), separação gabarito × resposta no banco, preservação de `MISSING` como `PENDING`, snapshots múltiplos em `exam_evaluations` e isolamento anti-IDOR Usuário A vs B (`404`).
- **E2E ([`tests/e2e/assessment.spec.ts`](../../tests/e2e/assessment.spec.ts)):** bloqueio anônimo (`302` / `401`), resolução, alteração, marcação explícita em branco, conclusão, conferência geral e por taxonomia e persistência após reload em `1440px`, `768px` e `390px`.
- **Evidências visuais (Playwright Chromium — zero overflow, zero erros de console/rede):**
  - Resolução Desktop `1440×900`: [`assessment-solve-desktop-1440.png`](../audit/evidence/marco-7/assessment-solve-desktop-1440.png)
  - Resolução Mobile `390×844`: [`assessment-solve-mobile-390.png`](../audit/evidence/marco-7/assessment-solve-mobile-390.png)
  - Resultado Geral Desktop `1440×900`: [`assessment-results-desktop-1440.png`](../audit/evidence/marco-7/assessment-results-desktop-1440.png)
  - Resultado Geral Tablet `768×1024`: [`assessment-results-tablet-768.png`](../audit/evidence/marco-7/assessment-results-tablet-768.png)
  - Resultado Geral Mobile `390×844`: [`assessment-results-mobile-390.png`](../audit/evidence/marco-7/assessment-results-mobile-390.png)
  - Desempenho por Matéria e Assunto `1440×900`: [`assessment-taxonomy-desktop-1440.png`](../audit/evidence/marco-7/assessment-taxonomy-desktop-1440.png)

---

## 8. Limitações Conhecidas e Fronteira de Escopo

- **Não implementado neste marco:** Dashboard analítico global com gráficos e tendências (**Marco 8**) e histórico comparativo avançado entre múltiplas provas (**Marco 9**).
- **Rate limiting em memória:** adequado para execução local e instância única; em produção multi-instância na Vercel, recomenda-se store distribuído (ex.: Redis/Upstash).
- **Banco remoto Neon:** pendente apenas de configuração externa de `DATABASE_URL` / `DATABASE_URL_UNPOOLED` para aplicar `0000`–`0003`.
