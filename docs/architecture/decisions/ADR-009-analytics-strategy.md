# ADR-009: Estratégia de Analytics e Pesquisa

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O produto precisa entregar dashboards rápidos, roll-up recursivo sem contagem dupla em profundidade arbitrária, comparação entre provas heterogêneas e busca textual em português.

## 2. Problema
Definir se o MVP deve introduzir tabelas materializadas/cache externo (Redis) e motor de busca dedicado (Elasticsearch/Algolia) ou operar diretamente sobre PostgreSQL otimizado.

## 3. Alternativas Avaliadas
1. **PostgreSQL nativo (queries agregadas únicas sobre `topic_node_closure` + índices compostos + `to_tsvector('portuguese')` + `pg_trgm`) + `revalidateTag` leve do Next.js.**
2. **Materialized Views + Redis + Meilisearch/Algolia desde o MVP.**

## 4. Decisão
Adotar a **Alternativa 1** no MVP, com gatilho objetivo de evolução (tabela de resumo por `(exam_id, topic_node_id)`) apenas se métricas reais de produção superarem `p95 > 500 ms`.

## 5. Justificativa
- Elimina risco de sincronização de caches distribuídos e custos mensais extras de infraestrutura para um volume alvo de até 10.000–20.000 questões por usuário (`NFR-001`).
- Garante consistência imediata após retificações de gabarito ou movimentações na árvore de taxonomia (`BR-020`).
- `COUNT(DISTINCT exam_question_id)` sobre `topic_node_closure` blinda contra dupla contagem hoje e no futuro (`BR-015`).

## 6. Consequências
- Exige disciplina na criação dos índices listados em `DATA_MODEL.md` e validação via `EXPLAIN ANALYZE` sob seed de 10.000 questões na Etapa 8.

## 7. Riscos
- Degradação se alguma query fizer consultas N+1 por nó da árvore. **Mitigação:** proibição explícita de N+1 na árvore; toda a árvore filtrada é agregada em consulta única.
