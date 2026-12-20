# Arquitetura da Taxonomia Hierárquica Dinâmica — `TAXONOMY_ARCHITECTURE.md`

## 1. Modelo Híbrido: Adjacency List (`parent_id`) + Closure Table (`topic_node_closure`)

Para atender simultaneamente a **profundidade ilimitada e assimétrica** (`BR-012`), **nós homônimos independentes** (`BR-013`), **integridade referencial forte** (`BR-014`) e **roll-up analítico rápido sem N+1** (`NFR-001`, `NFR-003`), a arquitetura combina duas estruturas complementares no PostgreSQL (`ADR-005`):

1. **`subjects` + `topic_nodes` (Fonte Canônica):** Define a matéria raiz e a relação pai-filho via `parent_id REFERENCES topic_nodes(id) ON DELETE RESTRICT`.
2. **`topic_node_closure` (Índice Materializado de Caminhos):** Armazena todos os pares `(ancestor_id, descendant_id, depth)` — incluindo auto-referência `(node_id, node_id, 0)` — mantidos atomicamente na mesma transação sempre que um nó é criado, movido ou mesclado.

```mermaid
flowchart TD
    SUBJ["Subject: Direito Previdenciario (UUID-S1)"]
    N1["TopicNode: Beneficios (UUID-N1, parent=null)"]
    N2["TopicNode: Beneficios em especie (UUID-N2, parent=N1)"]
    N3["TopicNode: Salario-familia (UUID-N3, parent=N2)"]
    N4A["TopicNode: Requisitos para concessao (UUID-N4A, parent=N3)"]
    N4B["TopicNode: Dependentes elegiveis (UUID-N4B, parent=N3)"]
    N4C["TopicNode: Valor e pagamento (UUID-N4C, parent=N3)"]

    SUBJ --> N1
    N1 --> N2
    N2 --> N3
    N3 --> N4A
    N3 --> N4B
    N3 --> N4C
```

---

## 2. Garantias Estruturais e Operações Críticas

### 2.1. Identificadores Estáveis e Nós Homônimos (`BR-013`)
- Cada nó possui um `UUID` próprio. O caminho exibido ao usuário (`Direito Previdenciário > Benefícios > Concessão`) é reconstruído deterministicamente ordenando `topic_node_closure` por `depth DESC` onde `descendant_id = :nodeId`.
- A constraint `UNIQUE NULLS NOT DISTINCT (user_id, subject_id, parent_id, normalized_name)` garante que:
  - Não existam dois filhos chamados `"Concessão"` sob o **mesmo pai**.
  - Dois nós chamados `"Concessão"` em **caminhos diferentes** (ou matérias diferentes) coexistam com 100% de independência.

### 2.2. Prevenção de Ciclos na Movimentação (`moveTopicNode`)
Ao mover o nó `X` (e toda a sua subárvore) para um novo pai `P`:
1. Validar que `X` e `P` pertencem ao mesmo `user_id`.
2. Rejeitar imediatamente se `X.id === P.id`.
3. Consultar `topic_node_closure` em transação: se existir linha com `ancestor_id = X.id AND descendant_id = P.id`, **`P` é descendente de `X` → bloquear com erro `TAXONOMY_CYCLE_DETECTED` (`422`)**.
4. Validar ausência de colisão de `normalized_name` entre os filhos atuais de `P`.
5. Na mesma transação ACID:
   - Atualizar `topic_nodes.parent_id = P.id` (e, se `P` estiver em outra matéria, atualizar `subject_id` de todos os nós da subárvore de `X` e de suas `question_classifications`).
   - Remover da `topic_node_closure` os caminhos antigos entre ancestrais externos de `X` e descendentes de `X`.
   - Inserir os novos caminhos cartesianos combinando ancestrais de `P` com descendentes de `X`, ajustando `depth`.
   - Registrar `audit_events` (`action = 'MOVE_NODE'`).

### 2.3. Mesclagem de Categorias Duplicadas (`mergeTopicNodes`)
Essencial para corrigir variações nominais geradas por IAs externas (ex.: *"Salário-família"* vs *"Salario familia"*):
1. Usuário escolhe nó origem `S` (a ser absorvido) e nó destino `T` (canônico), verificando que `T` não é descendente de `S`.
2. Em transação ACID:
   - Transferir todas as `question_classifications` de `S` para `T` (evitando duplicata caso a questão já esteja associada a `T`).
   - Reatribuir filhos diretos de `S` para `T` (mesclando recursivamente se houver filho com o mesmo `normalized_name` sob `T`).
   - Reconstruir `topic_node_closure` para os subnós movidos.
   - Remover `S` (agora vazio) e registrar `audit_events` (`action = 'MERGE_NODE'`).

### 2.4. Exclusão Controlada (`BR-014`)
- Se o nó possui `0` filhos e `0` questões associadas → exclusão física permitida.
- Se possui filhos ou questões → o banco bloqueia via `ON DELETE RESTRICT` e a UI oferece explicitamente: **Mesclar com outro assunto**, **Reatribuir para o nó pai** ou **Arquivar (`archived_at`)**.

### 2.5. Detecção de Caminhos Semelhantes na Importação (`BR-017`)
- Normalização canônica (`normalizeLabel`): `NFD` → remoção de diacríticos → lowercase → colapso de espaços/hífens/pontuação repetida.
- Busca em 2 estágios durante a prévia do JSON:
  1. **Match exato de caminho normalizado** sob o mesmo `user_id` → resolução automática (`MATCHED`).
  2. **Sem match exato** → consulta `pg_trgm` (`similarity(normalized_name, :segment) >= 0.45`) retornando até 5 sugestões ranqueadas com caminho completo para decisão explícita do usuário na prévia (`MAPPED_EXISTING` ou `CREATED_NEW`).

---

## 3. Consolidação Estatística (Roll-up) Sem Dupla Contagem

Para calcular o desempenho de toda a árvore de um usuário (filtrada por prova, período ou banca) em **uma única consulta SQL**:

1. Identificar o conjunto de questões elegíveis no filtro (`exam_questions` filtradas por `user_id`, `exam_id`, `taken_at`, `board`, `outcome`).
2. Fazer `JOIN` de `question_classifications` com `topic_node_closure` (`c.descendant_id = qc.topic_node_id`).
3. Agrupar por `c.ancestor_id` contabilizando cada questão **no máximo uma vez por nó ancestral** usando `COUNT(DISTINCT eq.id)` por estado (`CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`).
4. O serviço `AnalyticsService` recebe os contadores exatos por `node_id`, aplica as fórmulas oficiais do `AssessmentEngine` (`BR-007`, `BR-008`) e monta a árvore hierárquica tipada para a UI.
