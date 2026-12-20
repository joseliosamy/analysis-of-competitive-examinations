# Arquitetura de Importação JSON — `IMPORT_ARCHITECTURE.md`

## 1. Fluxo Técnico de Processamento (10 Etapas)

```mermaid
flowchart TD
    S1["1. JSON enviado pelo usuario\n(Upload de arquivo <= 2MB ou Colagem)"] --> S2["2. Recebimento no Backend\n(Route Handler + requireUser + Rate Limit + Tamanho)"]
    S2 --> S3["3. Validacao Sintatica\n(JSON.parse seguro + bloqueio de payload malformado)"]
    S3 --> S4["4. Validacao Estrutural\n(schemaVersion = 1.0 + Schema Zod estrito)"]
    S4 --> S5["5. Validacao de Negocio\n(Numeracao unica, alternativas, gabarito, BLANK vs MISSING, regras)"]
    S5 --> S6["6. Resolucao da Taxonomia\n(Match exato normalizado + sugestoes pg_trgm para nos desconhecidos)"]
    S6 --> S7["7. Pre-visualizacao\n(Persiste import_batch PREVIEWED + retorna resumo, alertas e diffs)"]
    S7 --> S8{"8. Confirmacao do Usuario\n(Resolucao explicita de categorias e conflitos)"}
    S8 -- "Cancelar" --> CANCEL["Marca batch CANCELLED\n(Zero gravacao em tabelas de dominio)"]
    S8 -- "Confirmar" --> S9["9. Transacao ACID no Neon\n(Bulk inserts: categorias -> prova -> questoes -> classificacoes -> import_items)"]
    S9 --> S10["10. Atualizacao das Analises\n(revalidateTag por userId + redirecionamento para detalhe da prova)"]
```

---

## 2. As 9 Camadas de Validação

Cada camada retorna erros tipados no formato `{ layer, severity: "ERROR" | "WARNING", questionNumber?, fieldPath, code, message }`:

| # | Camada | O que Valida | Severidade em Falha |
| --- | --- | --- | --- |
| 1 | **Validação do JSON** | Tamanho máximo (`2 MB`), encoding UTF-8, `JSON.parse` válido e ausência de chaves perigosas (`__proto__`, `constructor`). | `ERROR` (bloqueante) |
| 2 | **Validação do Esquema** | Presença de `schemaVersion` suportada (`"1.0"`), estrutura raiz (`exam`, `questions[]`) e limite máximo de `300` questões por lote (`NFR-007`). | `ERROR` (bloqueante) |
| 3 | **Validação de Campos** | Tipos obrigatórios (`questionNumber` inteiro > 0, `questionType` em `MULTIPLE_CHOICE`/`TRUE_FALSE`, strings dentro de limites, teto de `20` níveis por caminho taxonômico). | `ERROR` (bloqueante) |
| 4 | **Validação de Respostas** | Coerência `answerState` × `selectedAnswer`: `ANSWERED` exige valor dentro das opções válidas; `BLANK` exige `selectedAnswer = null`; `MISSING` ou ausência gera `WARNING` (questão será marcada `PENDING`, nunca `BLANK`). | `ERROR` (se inconsistente) / `WARNING` (se `PENDING`) |
| 5 | **Validação de Numeração** | `questionNumber` inteiro positivo; alerta se houver lacunas inesperadas face a `expectedQuestionCount`. | `ERROR` (inválido) / `WARNING` (lacuna) |
| 6 | **Validação de Duplicidades** | Proíbe dois itens com o mesmo `questionNumber` dentro do mesmo JSON; calcula `source_hash` (SHA-256 do JSON normalizado) para detectar reenvio de lote já importado. | `ERROR` (número duplicado) / `WARNING` (hash repetido) |
| 7 | **Validação de Categorias** | Identifica matérias/caminhos existentes (`MATCHED`), questões sem classificação (`UNCLASSIFIED`) e caminhos desconhecidos (`UNKNOWN` + sugestões `pg_trgm`), exigindo resolução explícita na prévia. | `WARNING` (exige decisão antes do commit) |
| 8 | **Validação de Regras de Prova** | Valida `scoringRule` (ex.: `pointsPerCorrect >= 0`, `voidPolicy` válida, `voidCustomPoints` numérico quando usado) e compatibilidade com `evaluationMode`. | `ERROR` (bloqueante) |
| 9 | **Validação de Consistência** | Valida `officialAnswer` contra `options` (em `MULTIPLE_CHOICE`) ou `TRUE`/`FALSE` (em `TRUE_FALSE`); se `isVoid = false` e `officialAnswer` ausente → sinaliza `PENDING`; se JSON trouxer campo de resultado da IA divergente do cálculo backend → exibe aviso informativo reforçando que o cálculo oficial é o do backend. | `ERROR` (gabarito fora das opções) / `WARNING` (`PENDING`/divergência) |

### Apresentação de Erros no Frontend
- **Sumário no topo da prévia:** Contadores claros de *Erros Bloqueantes* (impedem confirmação), *Avisos / Pendências* (permitem confirmação consciente) e *Categorias Desconhecidas* (exigem seleção de ação).
- **Agrupamento acionável:** Erros agrupados por questão (`Questão #14 — Gabarito 'F' não existe nas alternativas A–E`) e por ramo desconhecido (`Direito Previdenciário > Benefícios > Auxílio-reclusão` → seletor *"Mapear para existente"* ou *"Criar nova categoria"*).

---

## 3. Idempotência e Diferenciação dos 4 Cenários (Seção 9.3)

Ao receber o JSON, o backend calcula `source_hash = SHA-256(canonicalJson(payload))` e verifica `import_batches` e `exams` do `user_id`:

| Cenário | Como o Sistema Detecta | Comportamento Esperado |
| --- | --- | --- |
| **1. Repetição acidental** | Existe `import_batches` com mesmo `(user_id, source_hash)` e `status = 'COMMITTED'`. | Exibe alerta forte na prévia: *"Este arquivo já foi importado em DD/MM/AAAA na prova X"*. Bloqueia envio acidental por padrão, exigindo ação explícita se o usuário realmente quiser criar outra prova. |
| **2. Nova versão de uma importação** | `source_hash` diferente, porém usuário seleciona a mesma prova existente ou nome/data coincide. | Apresenta diff resumido (ex.: *"120 questões: 3 gabaritos alterados, 2 classificações atualizadas, 0 novas"*) e oferece modo **`UPDATE_EXISTING`**. |
| **3. Correção de prova existente** | Usuário confirma modo `UPDATE_EXISTING` sobre uma prova já analisada. | Atualiza questões por `(exam_id, question_number)` em transação ACID, registra `audit_events` (`IMPORT_CORRECTED`), muda `exams.status = 'CORRECTED'` e preserva histórico do lote anterior em `import_batches`. |
| **4. Importação de outra prova** | Novo `source_hash` e usuário seleciona *"Criar nova prova"*. | Executa modo **`CREATE_EXAM`** normalmente com `import_batch_id` exclusivo. |

> **Prevenção de duplo clique no commit:** O botão "Confirmar Importação" envia um `previewBatchId` (UUID gerado na etapa 7); o backend executa `UPDATE import_batches SET status = 'COMMITTING' WHERE id = :id AND status = 'PREVIEWED'` dentro da transação — se uma segunda requisição simultânea chegar, é rejeitada idempotentemente com `409 Conflict` / retorna o resultado já gravado.

---

## 4. Rastreabilidade Completa (Seção 9.4)

Todos os metadados exigidos permanecem auditáveis após a importação:
- **Em `import_batches`:** `raw_payload` (arquivo JSON original preservado), `schema_version`, `created_at` / `committed_at`, `user_id`, `status`, `question_count`, `summary_json` e `error_log`.
- **Em `import_items`:** mapeamento item a item da validação, categoria original sugerida pela IA vs categoria resolvida pelo usuário e ponteiro para `exam_question_id`.
- **Em `audit_events`:** toda alteração manual ou importação corrigida realizada **após** a importação original fica vinculada à prova/questão com `before_json` e `after_json`.
