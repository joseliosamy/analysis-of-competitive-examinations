# Implementação da Taxonomia Hierárquica (Marco 5)

**Data:** 2026-12-20  
**Branch de entrega:** `feat/taxonomy-tree`  
**Referências:** `docs/product/PRD.md`, `docs/product/BUSINESS_RULES.md` (`BR-012`–`BR-015`), `docs/architecture/DATA_MODEL.md`, `docs/architecture/TAXONOMY_ARCHITECTURE.md`, `docs/architecture/ADR.md` (`ADR-005`, `ADR-006`, `ADR-015`).

---

## 1. Visão Geral

O Marco 5 implementa o módulo completo de **Taxonomia Hierárquica de Conhecimentos** com profundidade variável, preparado para classificar questões e consolidar indicadores analíticos nos próximos marcos sem nenhuma limitação artificial a três níveis (`matéria / assunto / subassunto`).

- **Domínio e serviço:** [`src/modules/taxonomy/`](../../src/modules/taxonomy/)
- **Rotas de API protegidas:** [`src/app/api/taxonomy/`](../../src/app/api/taxonomy/)
- **Interface de gerenciamento:** [`src/app/(app)/taxonomy/page.tsx`](../../src/app/(app)/taxonomy/page.tsx) e [`src/components/taxonomy/`](../../src/components/taxonomy/)
- **Migration aditiva:** [`drizzle/0001_curly_piledriver.sql`](../../drizzle/0001_curly_piledriver.sql)

---

## 2. Modelagem de Dados e Profundidade Variável

A persistência utiliza o padrão **Adjacency List + Closure Table** (`ADR-005`) sobre PostgreSQL 16:

| Tabela | Papel | Restrições e Índices Principais |
| --- | --- | --- |
| `subjects` | Raízes da taxonomia (matérias, nível 0) por usuário | `UNIQUE (user_id, normalized_name)`, `CHECK (sort_order >= 0)`, `idx_subjects_user_sort (user_id, sort_order, name)` |
| `topic_nodes` | Nós de assuntos/subassuntos em profundidade arbitrária | `parent_id -> topic_nodes.id ON DELETE RESTRICT`, `subject_id -> subjects.id ON DELETE RESTRICT`, `CHECK (parent_id IS NULL OR parent_id <> id)`, `CHECK (sort_order >= 0)`, índices únicos parciais para irmãos raiz e irmãos com pai, `idx_topic_nodes_user_parent_sort` |
| `topic_node_closure` | Fecho transitivo `(ancestor_id, descendant_id, depth)` | `PK (ancestor_id, descendant_id)`, `CHECK (depth >= 0)`, `idx_closure_descendant_depth`, `idx_closure_ancestor_depth` |

### Adição de Campos no Marco 5 (`0001_curly_piledriver.sql`)

Migration puramente aditiva gerada via Drizzle Kit:
- `subjects.description` (`text`, opcional) e `subjects.sort_order` (`integer NOT NULL DEFAULT 0`)
- `topic_nodes.description` (`text`, opcional) e `topic_nodes.sort_order` (`integer NOT NULL DEFAULT 0`)
- `CHECK (sort_order >= 0)` e índices compostos de ordenação entre irmãos.

### Política de Profundidade

- A profundidade emerge exclusivamente dos relacionamentos `parent_id` e da closure table (`topic_node_closure`).
- Não existem colunas fixas para níveis (`assunto`, `subassunto`, etc.).
- **Limite operacional anti-abuso (`NFR-007`):** `MAX_TAXONOMY_DEPTH = 20` níveis por ramo (constante em [`src/modules/taxonomy/normalize.ts`](../../src/modules/taxonomy/normalize.ts)), validado tanto na criação quanto na movimentação considerando a altura da subárvore movida (`targetDepth + 1 + subtreeHeight <= 20`).

---

## 3. Regras de Integridade no Backend

Toda regra crítica é aplicada no servidor dentro de [`TaxonomyService`](../../src/modules/taxonomy/service.ts):

### 3.1. Prevenção de Ciclos e Concorrência
- Toda mutação estrutural (`createSubject`, `createTopicNode`, `moveTopicNode`, `reorder*`, `delete*`) executa dentro de `withTransaction(...)` adquirindo um lock transacional por usuário: `SELECT pg_advisory_xact_lock(hashtext(userId))`.
- Isso serializa movimentações concorrentes do mesmo usuário, eliminando condições de corrida do tipo *A move para B* simultâneo a *B move para A*.
- Antes de mover um nó `N` para `targetParentId`:
  1. Rejeita `targetParentId === N.id` (`CYCLE_DETECTED`, HTTP `422`).
  2. Consulta `topic_node_closure` verificando se `targetParentId` é descendente de `N`; se for, rejeita ciclos diretos ou indiretos (`CYCLE_DETECTED`, HTTP `422`).
  3. Valida no banco a restrição `CHECK (parent_id IS NULL OR parent_id <> id)` como segunda linha de defesa.

### 3.2. Movimentação Preservando Subárvore e Vínculos
Ao mover um nó `N` para outro pai (na mesma matéria ou em outra matéria ativa):
1. O UUID (`id`) de `N` e de todos os seus descendentes permanece inalterado.
2. As arestas externas da closure table são recalculadas atomicamente (`DELETE` dos caminhos antigos que cruzam a fronteira da subárvore + `INSERT` do produto cartesiano entre novos ancestrais e toda a subárvore de `N`).
3. Caso o movimento troque de matéria (`targetSubjectId !== N.subjectId`), `topic_nodes.subject_id` é atualizado para toda a subárvore e `question_classifications.subject_id` das classificações já vinculadas àqueles nós é sincronizado na mesma transação.

### 3.3. Detecção e Prevenção de Duplicidades
- Normalização determinística (`normalizeTaxonomyLabel`): `trim()`, colapso de espaços internos múltiplos, decomposição Unicode `NFD` com remoção de diacríticos (`[\u0300-\u036f]`) e conversão para minúsculas.
- Escopo:
  - **Matérias:** únicas por `(user_id, normalized_name)`.
  - **Assuntos/Subassuntos:** únicos entre **irmãos** (`(user_id, subject_id, normalized_name)` quando `parent_id IS NULL`; `(user_id, parent_id, normalized_name)` quando `parent_id IS NOT NULL`).
- **Homônimos permitidos (`BR-014`):** nós com o mesmo nome em ramos distintos (ex.: `Requisitos` sob `Salário-família` e `Requisitos` sob `Salário-maternidade`) são plenamente permitidos e desambiguados pelo caminho hierárquico e UUID estável.
- Em conflito (incluindo inserções concorrentes capturadas via código PostgreSQL `23505`), o backend retorna HTTP `409` (`DUPLICATE_CATEGORY`) acompanhado de `details.existing`, permitindo à UI oferecer seleção direta da categoria existente.

### 3.4. Exclusão Protegida e Desativação Segura
- **Exclusão física (`DELETE`):** bloqueada com HTTP `409` (`DEPENDENCY_EXISTS`) sempre que o nó/matéria possuir filhos, questões vinculadas (`question_classifications`) ou pesos de prova (`exam_subject_weights`). As chaves estrangeiras `ON DELETE RESTRICT` garantem proteção equivalente na camada SQL.
- **Desativação / Arquivamento (`archivedAt`):** preserva todo o histórico e vínculos existentes, sinalizando visualmente o nó como desativado e impedindo seu uso como destino de novos filhos ou movimentações (`INACTIVE_TARGET`, HTTP `422`). Pode ser reativado a qualquer momento.

### 3.5. Isolamento Multi-Tenant e Auditoria
- Todas as operações exigem sessão válida (`requireUser` / `requireApiUser`) e filtram estritamente por `userId` vindo da sessão (anti-IDOR).
- Tentativas de acessar, editar, mover, reordenar ou excluir nós de outro usuário retornam `404` sem revelar existência do registro.
- Mutações relevantes registram eventos sanitizados em `audit_events` (`TAXONOMY_SUBJECT_*`, `TAXONOMY_NODE_*`).

---

## 4. Contratos da API (`/api/taxonomy/*`)

Todas as rotas retornam `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`.

| Endpoint | Método | Finalidade |
| --- | --- | --- |
| `/api/taxonomy/tree` | `GET` | Retorna árvore hierárquica completa do usuário (`?includeInactive=true\|false`) sem consultas N+1 |
| `/api/taxonomy/search` | `GET` | Busca real no PostgreSQL (`?q=...&includeInactive=...`), ignorando acentos/maiúsculas e retornando `fullPath` completo |
| `/api/taxonomy/subjects` | `GET`, `POST` | Lista ou cria matéria raiz |
| `/api/taxonomy/subjects/[id]` | `PATCH`, `DELETE` | Edita nome/descrição/status ou executa exclusão protegida da matéria |
| `/api/taxonomy/subjects/reorder` | `POST` | Reordena matérias raiz (`orderedIds`) |
| `/api/taxonomy/nodes` | `POST` | Cria assunto/subassunto em qualquer profundidade |
| `/api/taxonomy/nodes/[id]` | `GET`, `PATCH`, `DELETE` | Inspeciona nó (com ancestrais e descendentes), edita ou executa exclusão protegida |
| `/api/taxonomy/nodes/[id]/move` | `POST` | Move nó e toda sua subárvore para outro pai/matéria com prevenção de ciclos |
| `/api/taxonomy/nodes/reorder` | `POST` | Reordena irmãos sob o mesmo pai sem alterar relações hierárquicas |

---

## 5. Performance e Ausência de Consultas N+1

- **`getTree`:** carrega matérias, nós e agregados de contagem de questões em 3 consultas diretas indexadas por `user_id` e constrói a árvore recursiva em memória em complexidade $O(N)$ (`buildTaxonomyTreeFromFlat`).
- **`search`:** filtra matérias e nós por `normalized_name LIKE '%termo%'` e reconstrói todos os caminhos ancestrais dos nós encontrados em uma **única consulta** `JOIN` na `topic_node_closure`, evitando qualquer loop de queries por resultado.

---

## 6. Interface e Evidências Visuais

A interface de gerenciamento está em `/taxonomy` ([`src/components/taxonomy/taxonomy-manager.tsx`](../../src/components/taxonomy/taxonomy-manager.tsx)):
- Árvore hierárquica acessível (`role="tree"` / `role="treeitem"`, `aria-expanded`, `aria-level`, `aria-selected`) com indentação controlada para ramos profundos + badge de profundidade (`N4+`).
- Painel inspetor com breadcrumb real clicável, contadores com `tabular-nums`, ações contextuais (criar filho, editar, mover, subir/descer entre irmãos, desativar/reativar e exclusão protegida com alternativa de desativação).
- Busca real com debounce (`250ms`) exibindo o caminho completo (`Matéria > Pai > ... > Nó`) e navegação direta para o item com expansão automática dos ancestrais.

Evidências visuais capturadas em navegador real (Playwright Chromium, zero overflow horizontal, zero erros de console, zero falhas de rede):
- Desktop `1440×900`: [`taxonomy-desktop-1440.png`](../audit/evidence/marco-5/taxonomy-desktop-1440.png)
- Busca com caminho completo (`1440×900`): [`taxonomy-search-desktop-1440.png`](../audit/evidence/marco-5/taxonomy-search-desktop-1440.png)
- Tablet `768×1024`: [`taxonomy-tablet-768.png`](../audit/evidence/marco-5/taxonomy-tablet-768.png)
- Mobile `390×844`: [`taxonomy-mobile-390.png`](../audit/evidence/marco-5/taxonomy-mobile-390.png)

---

## 7. Cobertura de Testes Executada

- **Unitários (`tests/unit/taxonomy-normalize.test.ts`):** normalização de acentos/espaços/caixa e construção $O(N)$ de árvore profunda com breadcrumbs e contagens.
- **Integração (`tests/integration/taxonomy.test.ts`):**
  - Árvore real de **8 níveis** (`Nivel 0` até `Nivel 7`) com ancestrais, descendentes e busca completa.
  - Prevenção de ciclos (auto-pai, filho direto, descendente distante e movimentações concorrentes).
  - Prevenção de duplicidades normalizadas e concorrentes, e permissão de homônimos em ramos diferentes.
  - Movimentação de subárvore entre matérias preservando UUIDs, descendentes e `question_classifications`.
  - Reordenação entre irmãos sem corromper relações pai-filho.
  - Exclusão protegida (`DEPENDENCY_EXISTS` para filhos e questões), desativação, rejeição de alvo inativo e reativação.
  - Isolamento estrito entre Usuário A e Usuário B (anti-IDOR).
- **E2E (`tests/e2e/taxonomy.spec.ts`):** acesso anônimo bloqueado (`302 /login` e `401`), criação de 5 níveis na UI, alerta de duplicidade com seleção do existente, busca sem acento, movimentação de subárvore, exclusão bloqueada -> desativar -> reativar, validados em `1440px`, `768px` e `390px`.

---

## 8. Fronteira de Escopo

Conforme o roadmap, **não** foram antecipados neste marco:
- Contrato JSON de importação, prompt mestre para IA externa e tela de importação (**Marco 6**).
- Motor de avaliação e cálculo de pontuação (**Marco 7**).
- Dashboard analítico, gráficos e comparação histórica de provas (**Marco 8**).
