# Contrato JSON v2.0 & Arquitetura do Banco de Questões

## 1. Visão Geral

O **Concurso Analytics** evoluiu de um importador exclusivo de provas (`schema_version: "1.0"`) para uma arquitetura normalizada preparada para um futuro **Banco de Questões**, mantendo **100% de compatibilidade** com o contrato v1.0 e preservando todos os dados históricos existentes.

- **Sem APIs pagas de IA:** o JSON continua sendo gerado externamente pelo usuário.
- **Compatibilidade retroativa:** `detectImportSchemaVersion()` identifica automaticamente `"1.0"` e `"2.0"` (removendo blocos Markdown ```` ```json ... ``` ```` se presentes).

## 2. Schema Relacional Aditivo (`drizzle/0007_nostalgic_prima.sql`)

Todas as tabelas novas usam o prefixo `qb_` e foram adicionadas sem alterar ou remover nenhuma tabela/coluna existente:

| Tabela | Responsabilidade |
| --- | --- |
| `qb_source_documents` | Documentos de origem (`BOOKLET`, `OFFICIAL_KEY`, `USER_ANSWERS`, `OTHER`) sem armazenar PDFs no banco |
| `qb_booklets` | Cadernos/tipos de prova (`code`, `label`, `color`) |
| `qb_materials` | Materiais compartilhados (`TEXT`, `HYPOTHETICAL`, `INSTRUCTION`, `TABLE`, `IMAGE_REF`, `FORMULA`, `OTHER`) com `content_hash` |
| `qb_questions` | Entidade canônica reutilizável de questão (suporta os 9 formatos) com procedência centralizada e `content_hash` |
| `qb_question_materials` | Associação M:N entre questões e materiais compartilhados (evita duplicação de texto) |
| `qb_question_occurrences` | Ocorrência da questão em prova/caderno/página/número específicos |
| `qb_answer_key_versions` | Versões do gabarito oficial (`PRELIMINARY`, `DEFINITIVE`, `RECTIFIED`, `FINAL`) |
| `qb_answer_key_items` | Resposta aceita / anulação por questão em cada versão de gabarito |
| `qb_user_attempts` | Tentativas pessoais do usuário separadas da questão global |
| `qb_user_attempt_answers` | Respostas individuais (`ANSWERED`, `BLANK`, `MISSING`, `ILLEGIBLE`) por tentativa |

## 3. Formatos de Questão Suportados (`ExtendedQuestionType`)

- **Correção automática no backend** ([extended-engine.ts](../../src/modules/assessment/extended-engine.ts)):
  - `TRUE_FALSE` (`TRUE`/`FALSE`, aceitando `C`/`E`)
  - `SINGLE_CHOICE` (4, 5 ou mais alternativas)
  - `MULTIPLE_SELECT` (igualdade de conjunto independente de ordem)
  - `NUMERIC` (igualdade exata, `numeric_tolerance` ou `numeric_range`)
- **Preservados como `PENDING` para avaliação manual/futura:**
  - `DISCURSIVE`, `MATCHING`, `ORDERING`, `FILL_IN`, `OTHER`

## 4. Deduplicação e Segurança

- `computeQuestionContentHash()` normaliza tipo, enunciado e alternativas (NFKC, colapso de espaços, lowercase) para gerar fingerprint SHA-256.
- Diferenças materiais preservam registros distintos; coincidências sinalizam `POSSIBLE_DUPLICATE_QUESTION` (`WARNING`) para revisão explícita.
- Nenhuma operação SQL destrutiva foi incluída na migration `0007`.

## 5. Arquivos Principais

- Schema: [question-bank.ts](../../src/server/db/schema/question-bank.ts)
- Contrato v2.0 (Zod): [contract-v2.ts](../../src/modules/imports/contract-v2.ts)
- Adaptador & validador v2.0: [adapter.ts](../../src/modules/imports/adapter.ts)
- Motor estendido: [extended-engine.ts](../../src/modules/assessment/extended-engine.ts)
- Testes unitários: [import-v2-and-engine.test.ts](../../tests/unit/import-v2-and-engine.test.ts)
