# ADR-006: Modelagem de Provas, Questões e Respostas

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
Questões de concursos variam entre múltipla escolha (com quantidade variável de alternativas) e certo/errado, podem ser importadas sem enunciado, podem estar em branco ou sem informação no JSON e exigem unicidade de numeração por prova.

## 2. Problema
Modelar `exams`, `exam_questions` e `question_classifications` equilibrando simplicidade no MVP, integridade estrita e extensibilidade futura.

## 3. Alternativas Avaliadas
1. **Colunas fixas (`option_a`..`option_e`) e tabela separada `exam_attempts` já no MVP.**
2. **`exam_questions` com `options_json` (JSONB validado), `answer_state` explícito (`ANSWERED`/`BLANK`/`MISSING`), configuração de pontuação embutida em `exams` e `question_classifications` com índice parcial `is_primary = true`.**

## 4. Decisão
Adotar a **Alternativa 2** (`DATA_MODEL.md` e `QUESTION_BANK_ARCHITECTURE.md`).

## 5. Justificativa
- `options_json` (nullable) suporta 2, 4, 5 ou 6+ alternativas sem rigidez e funciona mesmo quando a importação traz apenas o espelho do gabarito sem enunciado/alternativas.
- `answer_state` + `CHECK` constraint no PostgreSQL tornam estruturalmente impossível confundir `BLANK` com `MISSING` (`BR-002`).
- `question_classifications` com `UNIQUE (exam_question_id) WHERE is_primary = true` impõe classificação principal única no MVP e permite habilitar classificações secundárias (`FR-024`) futuramente sem migration destrutiva.
- Evita complexidade prematura de `exam_attempts` no MVP mantendo migração aditiva limpa quando `FR-009` (*Could Have*) for priorizado.

## 6. Consequências
- Queries de prova e dashboard permanecem diretas e enxutas no MVP.
- Quando múltiplas tentativas (`FR-009`) entrarem no futuro, exigirá migration aditiva movendo respostas para `exam_attempts`/`question_responses`.

## 7. Riscos
- Estrutura de `options_json` sem schema no banco. **Mitigação:** validação estrita com Zod em toda entrada de escrita/importação.
