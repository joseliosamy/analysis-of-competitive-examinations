# Diagrama Entidade-Relacionamento e Políticas de Integridade — `ER_DIAGRAM.md`

## 1. Diagrama ER (Mermaid)

```mermaid
erDiagram
    USERS ||--o{ EXAMS : "possui"
    USERS ||--o{ SUBJECTS : "organiza"
    USERS ||--o{ TOPIC_NODES : "organiza"
    USERS ||--o{ SCORING_PRESETS : "salva"
    USERS ||--o{ IMPORT_BATCHES : "executa"
    USERS ||--o{ AUDIT_EVENTS : "registra"

    EXAMS ||--o{ EXAM_QUESTIONS : "contem"
    EXAMS ||--o{ EXAM_SUBJECT_WEIGHTS : "pondera"
    EXAMS ||--o{ IMPORT_BATCHES : "alimentada_por"

    SUBJECTS ||--o{ TOPIC_NODES : "raiz_de"
    SUBJECTS ||--o{ EXAM_SUBJECT_WEIGHTS : "tem_peso"
    SUBJECTS ||--o{ QUESTION_CLASSIFICATIONS : "classifica"

    TOPIC_NODES ||--o{ TOPIC_NODES : "pai_de"
    TOPIC_NODES ||--o{ TOPIC_NODE_CLOSURE : "ancestral"
    TOPIC_NODES ||--o{ TOPIC_NODE_CLOSURE : "descendente"
    TOPIC_NODES ||--o{ QUESTION_CLASSIFICATIONS : "categoria_final"

    EXAM_QUESTIONS ||--o{ QUESTION_CLASSIFICATIONS : "classificada_em"
    IMPORT_BATCHES ||--o{ IMPORT_ITEMS : "detalha"
    IMPORT_BATCHES ||--o{ EXAM_QUESTIONS : "origina"
    EXAM_QUESTIONS ||--o{ IMPORT_ITEMS : "referenciada_por"

    USERS {
        uuid id PK
        text email UK
        text name
    }

    EXAMS {
        uuid id PK
        uuid user_id FK
        text name
        text contest_name
        text board
        date taken_at
        text origin_type
        text evaluation_mode
        numeric points_per_correct
        numeric points_per_wrong
        numeric points_per_blank
        text void_policy
        boolean allow_negative_score
        text status
        int version
    }

    EXAM_QUESTIONS {
        uuid id PK
        uuid user_id FK
        uuid exam_id FK
        int question_number
        text question_type
        text statement
        jsonb options_json
        text answer_state
        text selected_answer
        text official_answer
        boolean is_void
        numeric void_custom_points
        numeric weight
        boolean needs_review
        text data_source
        uuid import_batch_id FK
        int version
    }

    SUBJECTS {
        uuid id PK
        uuid user_id FK
        text name
        text normalized_name
        text color_token
    }

    TOPIC_NODES {
        uuid id PK
        uuid user_id FK
        uuid subject_id FK
        uuid parent_id FK
        text name
        text normalized_name
        timestamptz archived_at
    }

    TOPIC_NODE_CLOSURE {
        uuid ancestor_id PK,FK
        uuid descendant_id PK,FK
        int depth
    }

    QUESTION_CLASSIFICATIONS {
        uuid id PK
        uuid user_id FK
        uuid exam_question_id FK
        uuid subject_id FK
        uuid topic_node_id FK
        boolean is_primary
    }

    IMPORT_BATCHES {
        uuid id PK
        uuid user_id FK
        uuid exam_id FK
        text schema_version
        text source_hash
        text status
        jsonb raw_payload
    }

    IMPORT_ITEMS {
        uuid id PK
        uuid batch_id FK
        int question_number
        text validation_status
        text resolution_action
        uuid exam_question_id FK
    }

    SCORING_PRESETS {
        uuid id PK
        uuid user_id FK
        text name
        numeric points_per_correct
        numeric points_per_wrong
        text void_policy
    }

    EXAM_SUBJECT_WEIGHTS {
        uuid exam_id PK,FK
        uuid subject_id PK,FK
        numeric weight
    }

    AUDIT_EVENTS {
        uuid id PK
        uuid user_id FK
        text entity_type
        uuid entity_id
        text action
        jsonb before_json
        jsonb after_json
    }
```

---

## 2. Matriz de Políticas de Exclusão (Referential Integrity)

| Relacionamento | Política SQL | Comportamento Esperado |
| --- | --- | --- |
| `exams` → `exam_questions` | `ON DELETE CASCADE` | Excluir uma prova (após confirmação explícita `UC-10`) remove todas as suas questões e classificações, preservando `subjects` e `topic_nodes`. |
| `exam_questions` → `question_classifications` | `ON DELETE CASCADE` | Remover questão limpa sua associação de classificação automaticamente. |
| `topic_nodes (pai)` → `topic_nodes (filho)` | **`ON DELETE RESTRICT`** | **Proíbe exclusão em cascata silenciosa (`BR-014`).** Nó com filhos exige mover, reatribuir ou mesclar primeiro. |
| `topic_nodes` → `question_classifications` | **`ON DELETE RESTRICT`** | **Impede perda silenciosa de classificações.** Nó com questões associadas só pode ser removido após reatribuição/merge ou arquivamento (`archived_at`). |
| `subjects` → `topic_nodes` / `question_classifications` | **`ON DELETE RESTRICT`** | Impede apagar matéria que contenha assuntos ou questões históricas. |
| `import_batches` → `exam_questions` | `ON DELETE SET NULL` | Preserva as questões mesmo que um lote antigo venha a ser expurgado administrativamente. |
| `users` → entidades de domínio | `ON DELETE CASCADE` | Permite exclusão completa de conta (privacidade/LGPD) de forma limpa. |
