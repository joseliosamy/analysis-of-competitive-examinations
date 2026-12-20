# Modelo de Domínio — `DOMAIN_MODEL.md`

## 1. Agregados e Entidades de Domínio

O domínio da plataforma é estruturado em torno de **5 agregados principais**, todos pertencentes ao contexto de um `User` proprietário:

```mermaid
classDiagram
    class User {
        +UUID id
        +string email
        +string name
    }

    class Exam {
        +UUID id
        +UUID userId
        +string name
        +string contestName
        +string board
        +Date takenAt
        +ExamOriginType originType
        +EvaluationMode evaluationMode
        +ScoringRule scoringRule
        +ExamStatus status
    }

    class ExamQuestion {
        +UUID id
        +UUID examId
        +int questionNumber
        +QuestionType questionType
        +string statement
        +QuestionOption[] options
        +AnswerState answerState
        +string selectedAnswer
        +string officialAnswer
        +boolean isVoid
        +decimal voidCustomPoints
        +decimal weight
        +boolean needsReview
    }

    class Subject {
        +UUID id
        +UUID userId
        +string name
        +string normalizedName
    }

    class TopicNode {
        +UUID id
        +UUID userId
        +UUID subjectId
        +UUID parentId
        +string name
        +string normalizedName
    }

    class ImportBatch {
        +UUID id
        +UUID userId
        +string schemaVersion
        +string sourceHash
        +ImportStatus status
        +jsonb rawPayload
    }

    User "1" --> "0..*" Exam : possui
    User "1" --> "0..*" Subject : organiza
    User "1" --> "0..*" ImportBatch : executa
    Exam "1" *-- "0..*" ExamQuestion : contem
    Subject "1" *-- "0..*" TopicNode : raiz de
    TopicNode "0..1" --> "0..*" TopicNode : pai de
    ExamQuestion "0..*" --> "0..1" TopicNode : classificacao principal
    ImportBatch "0..1" --> "0..*" ExamQuestion : origina
```

---

## 2. Objetos de Valor (Value Objects) e Enums Canônicos

### 2.1. Reconciliação de Estados da Questão
Para alinhar integralmente a terminologia do PRD (Marco 1) com a arquitetura do motor (Marco 2), o domínio adota o enum canônico `EvaluationOutcome`:

| Enum Canônico (Código) | Equivalente no PRD | Rótulo na UI (pt-BR) | Entra em $N_v$? |
| --- | --- | --- | --- |
| `CORRECT` | `CORRECT` (Acerto) | Correta | Sim |
| `INCORRECT` | `WRONG` (Erro) | Incorreta | Sim |
| `BLANK` | `BLANK` (Em branco) | Em branco | Sim |
| `VOID` | `ANNULLED` (Anulada) | Anulada | Não |
| `PENDING` | `PENDING` (Pendente) | Pendente | Não |

### 2.2. Outros Enums de Domínio
- **`ExamOriginType`:** `OFFICIAL_CONTEST` | `OWN_SIMULATED` | `THIRD_PARTY_SIMULATED` | `PAST_EXAM` | `CUSTOM_EXAM`
- **`EvaluationMode`:** `MULTIPLE_CHOICE` | `TRUE_FALSE` | `MIXED`
- **`ExamStatus`:** `DRAFT` | `INCOMPLETE` | `ANALYZED` | `CORRECTED`
- **`QuestionType`:** `MULTIPLE_CHOICE` | `TRUE_FALSE`
- **`AnswerState`:** `ANSWERED` | `BLANK` | `MISSING`
- **`VoidPolicy`:** `EXCLUDE_FROM_TOTAL` (padrão) | `AWARD_ALL` | `CUSTOM_POINTS`
- **`DataSource`:** `JSON_IMPORT` | `MANUAL_ENTRY` | `MANUAL_EDIT`
- **`ImportBatchStatus`:** `PREVIEWED` | `COMMITTED` | `FAILED` | `CANCELLED`

### 2.3. Value Object `ScoringRule`
```text
ScoringRule {
  pointsPerCorrect: Decimal (>= 0, padrao 1.0)
  pointsPerWrong:   Decimal (<= 0 ou real, padrao 0.0)
  pointsPerBlank:   Decimal (padrao 0.0)
  voidPolicy:       VoidPolicy (padrao EXCLUDE_FROM_TOTAL)
  allowNegativeScore: boolean (padrao true)
}
```

### 2.4. Value Object `AssessmentSummary` (11 Indicadores Derivados)
Calculado dinamicamente pelo `AssessmentEngine` (nunca armazenado como verdade independente que possa ficar obsoleta):
- `totalQuestions` ($N_{\text{total}}$)
- `validQuestions` ($N_v$)
- `correctCount` ($N_c$)
- `incorrectCount` ($N_w$)
- `blankCount` ($N_b$)
- `voidCount` ($N_a$)
- `pendingCount` ($N_p$)
- `grossScore` ($P_{\text{bruta}}$)
- `netScore` ($P_{\text{liq}}$)
- `maxPossibleScore` ($P_{\text{max}}$)
- `overallAccuracyPct` ($A$, ou `null` se $N_v = 0$)
- `answeredPrecisionPct` ($Pr$, ou `null` se $N_c + N_w = 0$)
- `responseRatePct` ($Tr$, ou `null` se $N_v = 0$)

---

## 3. Invariantes Críticas do Domínio

1. **Invariante de Resposta (`BR-002`):** Se `answerState === "ANSWERED"`, `selectedAnswer` é obrigatório e deve existir no conjunto válido de opções da questão. Se `answerState === "BLANK"` ou `"MISSING"`, `selectedAnswer` deve ser `null`.
2. **Invariante de Numeração (`BR-011`):** Não existem duas `ExamQuestion` com o mesmo `questionNumber` no mesmo `Exam`.
3. **Invariante de Taxonomia (`BR-013`, `BR-014`):** Todo `TopicNode` pertence ao mesmo `userId` e `subjectId` de seu `parent` (quando `parentId !== null`), e o grafo formado por `parentId` é estritamente acíclico.
4. **Invariante de Classificação Principal (`BR-015`):** No MVP, cada `ExamQuestion` possui no máximo **1** classificação principal (`isPrimary = true`), impedindo qualquer duplicidade na consolidação.
5. **Invariante de Propriedade (`BR-023`):** Nenhuma associação entre entidades (`Exam`, `ExamQuestion`, `Subject`, `TopicNode`, `ImportBatch`) pode cruzar fronteiras de `userId`.
