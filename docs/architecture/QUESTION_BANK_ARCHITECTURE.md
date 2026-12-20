# Arquitetura do Banco de Questões e Provas — `QUESTION_BANK_ARCHITECTURE.md`

## 1. Representação de Provas (`exams`)

Cada prova encapsula tanto os metadados históricos quanto as regras de avaliação aplicáveis a todas as suas questões:
- **Identificação contextual:** `name`, `contest_name`, `board`, `taken_at`, `origin_type` (5 origens oficiais), `description`, `expected_question_count`.
- **Regras de pontuação integradas:** `evaluation_mode`, `points_per_correct`, `points_per_wrong`, `points_per_blank`, `void_policy`, `allow_negative_score`, mais tabela opcional `exam_subject_weights` para pesos distintos por disciplina (`FR-018`).
- **Ciclo de Estado Derivado (`ExamStatus`):**
  - `DRAFT`: `0` questões cadastradas.
  - `INCOMPLETE`: possui questões, mas `totalQuestions < expectedQuestionCount` **ou** existe ao menos 1 questão com status `PENDING`.
  - `ANALYZED`: todas as questões esperadas estão presentes e nenhuma está `PENDING` (antes de retificações posteriores).
  - `CORRECTED`: prova previamente analisada que recebeu alteração controlada posterior de gabarito, resposta, anulação, regra de pontuação ou importação corrigida (`BR-020`).

---

## 2. Representação de Questões (`exam_questions`)

### 2.1. Questões Sem Enunciado
Muitas vezes o candidato importa apenas o espelho do gabarito + classificação temática sem o texto completo das 120 questões.
- `statement` é `NULL` (opcional) no banco e no contrato JSON.
- Na interface, questões sem enunciado exibem um rótulo limpo e informativo (ex.: *"Questão #42 — Enunciado não informado"*) mantendo plenamente funcionais todas as métricas, gabarito, resposta marcada, classificação e opção de preencher o enunciado depois via edição controlada.

### 2.2. Alternativas Configuráveis em Múltipla Escolha (`BR-010`)
- Em vez de 5 colunas rígidas (`option_a`..`option_e`), as alternativas de `MULTIPLE_CHOICE` são armazenadas em `options_json` (`JSONB`) validado por Zod como array de objetos `{ key: string, text: string | null }`:
  - Suporta provas de 4 alternativas (`A`–`D`), 5 alternativas (`A`–`E`), 6 alternativas ou chaves numéricas/alfanuméricas.
  - Permite também `options_json = NULL` quando a importação trouxer apenas o gabarito resumido (ex.: `selectedAnswer: "C"`, `officialAnswer: "D"`), validando apenas que `selectedAnswer` e `officialAnswer` sigam formato de alternativa não vazio (e quando `options_json` estiver presente, valida estritamente que ambos pertencem às chaves existentes em `options_json`).
- Em `TRUE_FALSE` (Certo ou Errado), `options_json` é `NULL` e os valores válidos aceitos são normalizados para `TRUE` (aceitando `"C"`, `"CERTO"`, `"TRUE"`, `"V"`) e `FALSE` (aceitando `"E"`, `"ERRADO"`, `"FALSE"`, `"F"`).

### 2.3. Separação Rigorosa entre `ANSWERED`, `BLANK` e `MISSING` (`BR-002`)
Para impedir qualquer ambiguidade entre resposta em branco e dado ausente no JSON, o modelo adota dois campos coordenados com constraint `CHECK` no PostgreSQL:

| Situação Real | `answer_state` | `selected_answer` | Resultado no Motor (se não anulada e com gabarito) |
| --- | --- | --- | --- |
| Candidato marcou alternativa `C` | `'ANSWERED'` | `'C'` | `CORRECT` ou `INCORRECT` |
| Candidato deixou em branco explicitamente | `'BLANK'` | `NULL` | `BLANK` (entra em $N_v$) |
| Campo ausente/não informado no JSON | `'MISSING'` | `NULL` | `PENDING` (fora de $N_v$, gera alerta) |

### 2.4. Classificação Principal e Evolução Multi-Assunto
- No MVP, cada questão possui `0` ou `1` linha em `question_classifications` com `is_primary = true`:
  - `0` linhas → questão tratada explicitamente como **`Sem classificação`** (`BR-016`).
  - `1` linha com `subject_id` e `topic_node_id = NULL` → classificada apenas na Matéria (exibida em `"Geral / Sem assunto específico"` dentro da matéria).
  - `1` linha com `subject_id` e `topic_node_id = UUID` → classificada até a categoria final, herdando automaticamente todo o caminho ancestral via `topic_node_closure`.
- **Evolução futura (`FR-024`):** Basta permitir linhas adicionais com `is_primary = false` na mesma tabela `question_classifications`, sem alterar schema nem consultas de roll-up (que já usam `COUNT(DISTINCT exam_question_id)`).

### 2.5. Evolução Futura para Múltiplas Tentativas (`FR-009`)
No MVP, `answer_state` e `selected_answer` residem em `exam_questions` para manter simplicidade de escrita e leitura (`ADR-006`). Quando `FR-009` (*Could Have*) for implementado no Marco 6+, a migração aditiva criará `exam_attempts` e `question_responses` migrando as respostas atuais para a tentativa #1 sem perda de dados.
