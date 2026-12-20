# Arquitetura do Motor de Avaliação — `ASSESSMENT_ENGINE_ARCHITECTURE.md`

## 1. Princípio Central: Separação Estrita entre Entrada e Resultado

O banco de dados armazena apenas **fatos primários** (`answer_state`, `selected_answer`, `official_answer`, `is_void`, `void_custom_points`, `weight` e `scoringRule` da prova). O **resultado** e a **pontuação** são sempre derivados deterministicamente no backend pelo módulo puro `src/modules/assessment/engine.ts` (`ADR-007`, `BR-003`).

---

## 2. Fluxo de Classificação e Cálculo por Questão

```mermaid
flowchart TD
    IN["Entrada: ExamQuestion + ScoringRule + SubjectWeight"] --> C1{"is_void === true?"}
    C1 -- "Sim" --> S_VOID["Outcome = VOID\n(Pontos conforme voidPolicy:\nEXCLUDE=0, AWARD_ALL=+pc*w, CUSTOM=customPts)"]
    C1 -- "Nao" --> C2{"official_answer ausente\nOU answer_state === MISSING\nOU resposta fora das opcoes?"}
    C2 -- "Sim" --> S_PEND["Outcome = PENDING\n(Fora de N_v; 0 pts; gera alerta)"]
    C2 -- "Nao" --> C3{"answer_state === BLANK?"}
    C3 -- "Sim" --> S_BLANK["Outcome = BLANK\n(Entra em N_v; pontos = pb * w)"]
    C3 -- "Nao" --> C4{"normalize(selected) === normalize(official)?"}
    C4 -- "Sim" --> S_CORR["Outcome = CORRECT\n(Entra em N_v e N_r; pontos = pc * w)"]
    C4 -- "Nao" --> S_INC["Outcome = INCORRECT\n(Entra em N_v e N_r; pontos = pw * w)"]
```

### Tabela de Estados Canônicos

| Estado | Condição de Entrada | Entra em $N_v$? | Entra em $N_r$? | Pontuação Aplicada |
| --- | --- | --- | --- | --- |
| `CORRECT` | Não anulada, gabarito presente, `ANSWERED`, resposta normalizada igual ao gabarito | Sim | Sim | $+p_c \cdot w_{\text{efetivo}}$ |
| `INCORRECT` | Não anulada, gabarito presente, `ANSWERED`, resposta normalizada diferente do gabarito | Sim | Sim | $+p_w \cdot w_{\text{efetivo}}$ (negativo em provas com penalização) |
| `BLANK` | Não anulada, gabarito presente, `answer_state = 'BLANK'` | Sim | Não | $+p_b \cdot w_{\text{efetivo}}$ |
| `VOID` | `is_void = true` | Não | Não | `0` (`EXCLUDE_FROM_TOTAL`), $+p_c \cdot w_{\text{efetivo}}$ (`AWARD_ALL`) ou `void_custom_points` (`CUSTOM_POINTS`) |
| `PENDING` | Não anulada e faltam dados obrigatórios (`MISSING` ou `official_answer` nulo/inválido) | Não | Não | `0` (sinalizada como pendente) |

> **Peso efetivo ($w_{\text{efetivo}}$):** $w_{\text{efetivo}} = \text{question.weight} \times \text{examSubjectWeight (padrão 1.0)}$.

---

## 3. Configuração de Pontuação Sem Alteração de Código

Toda regra varia exclusivamente por dados em `exams` (e `exam_subject_weights`), permitindo suportar sem código customizado:
- **Tradicional (FCC/FGV/Vunesp):** `pointsPerCorrect = 1`, `pointsPerWrong = 0`, `pointsPerBlank = 0`, `voidPolicy = 'EXCLUDE_FROM_TOTAL'`.
- **Cebraspe Certo/Errado (1 errada anula 1 certa):** `pointsPerCorrect = 1`, `pointsPerWrong = -1`, `pointsPerBlank = 0`, `allowNegativeScore = true` (ou `false` para piso zero).
- **Penalização fracionária (ex.: -0,25 ou -0,50 por erro):** suportada nativamente por `NUMERIC(8,4)` sem imprecisão binária.
- **Múltipla escolha com 4 ou 5+ alternativas / Certo ou Errado / Mista:** normalização desacoplada por `questionType` da questão individual.

---

## 4. Derivação dos Indicadores e Precisão Numérica

O motor calcula o objeto `AssessmentSummary` aplicando exatamente as fórmulas de `BR-007` e `BR-008`:
- Contadores inteiros: `totalQuestions`, `validQuestions`, `correctCount`, `incorrectCount`, `blankCount`, `voidCount`, `pendingCount`.
- Pontuações (aritmética decimal exata via `Decimal`/inteiros escalados internamente): `grossScore`, `netScore`, `maxPossibleScore`.
- Percentuais: `overallAccuracyPct` (`null` se $N_v = 0$), `answeredPrecisionPct` (`null` se $N_c + N_w = 0$), `responseRatePct` (`null` se $N_v = 0$).

---

## 5. Arquitetura de Reprocessamento e Consistência

Como os resultados não são duplicados em colunas desnormalizadas na v1, o **reprocessamento é intrinsecamente consistente e automático**:

| Evento Disparador | Ação Transacional no Banco | Efeito Imediato nas Análises |
| --- | --- | --- |
| Alteração de `official_answer` | Atualiza `exam_questions`, registra `audit_events`, atualiza `exams.status` (`CORRECTED` se aplicável) | Próxima leitura de prova, taxonomia e dashboard reflete o novo resultado; `revalidateTag` invalida cache de rota |
| Correção de `selected_answer` / `answer_state` | Atualiza `exam_questions` + `audit_events` + recalcula `exams.status` | Instantâneo após invalidação de cache Next.js |
| Marcação/desmarcação de `is_void` | Atualiza `exam_questions` + `audit_events` + recalcula `exams.status` | Instantâneo |
| Mudança de `scoringRule` na prova | Atualiza `exams` + `audit_events` + `exams.status = 'CORRECTED'` | Recalcula pontuação bruta/líquida de toda a prova automaticamente |
| Mudança de classificação ou `move`/`merge` de nó | Atualiza `question_classifications` / `topic_node_closure` + `audit_events` | Roll-ups da árvore e filtros refletem imediatamente a nova taxonomia |

> **Escopo de revalidação Next.js:** Mutações acionam `revalidateTag('user:${userId}:analytics')` e `revalidateTag('user:${userId}:exam:${examId}')`, eliminando qualquer janela de dados obsoletos.
