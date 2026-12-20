# ADR-005: Arquitetura da Hierarquia de Conhecimentos

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O PRD (`FR-019`–`FR-022`, `BR-012`–`BR-015`) exige uma taxonomia dinâmica sem limite fixo de profundidade, assimétrica entre matérias, com suporte a nós homônimos em caminhos distintos, movimentação segura e consolidação estatística bottom-up sem contagem dupla.

## 2. Problema
Escolher a modelagem relacional da árvore no PostgreSQL que garanta integridade referencial, prevenção de ciclos e roll-ups rápidos sem queries N+1.

## 3. Alternativas Avaliadas
1. **Adjacency List pura (`parent_id` + `WITH RECURSIVE` em toda consulta).**
2. **Materialized Path (`ltree` apenas).**
3. **Modelo Híbrido: `subjects` + `topic_nodes` (`parent_id` com `ON DELETE RESTRICT`) + `topic_node_closure` (Closure Table mantida em transação).**

## 4. Decisão
Adotar a **Alternativa 3 (Modelo Híbrido `subjects` + `topic_nodes` + `topic_node_closure`)** com `UNIQUE NULLS NOT DISTINCT (user_id, subject_id, parent_id, normalized_name)`.

## 5. Justificativa
- `topic_nodes.parent_id` mantém a fonte canônica normalizada com FK real (`ON DELETE RESTRICT` impedindo perda silenciosa de filhos/questões) e suporte natural a nós homônimos por UUID.
- `topic_node_closure` elimina recursão em runtime nas consultas de roll-up do dashboard e filtros por subárvore, reduzindo consultas hierárquicas a um único `JOIN` indexado com `COUNT(DISTINCT exam_question_id)`.
- Verificação de ciclo em `moveTopicNode` torna-se uma consulta O(1) indexada (`ancestor_id = X AND descendant_id = P`).

## 6. Consequências
- Operações de escrita na árvore (`create`, `move`, `merge`) têm código levemente mais elaborado para atualizar `topic_node_closure` na mesma transação ACID — amplamente compensado pela velocidade e simplicidade das leituras analíticas.

## 7. Riscos
- Dessincronização entre `parent_id` e `topic_node_closure` se algum código atualizar `topic_nodes` diretamente fora do `TaxonomyService`. **Mitigação:** encapsular toda mutação de taxonomia exclusivamente no `TaxonomyService` com cobertura total de testes de integração.
