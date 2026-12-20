# ADR-004: Estratégia de Banco de Dados (Neon PostgreSQL + Drizzle ORM)

- **Status:** Aceita (encerra `PEN-02` do Marco 1)
- **Data:** 2026-12-20

## 1. Contexto
O produto exige integridade referencial forte, transações ACID para importação em lote, hierarquia dinâmica de profundidade variável, busca textual em português e compatibilidade com funções serverless da Vercel.

## 2. Problema
Confirmar o banco de dados, o ORM e a estratégia de conexão/migrations adequados ao domínio e à hospedagem serverless.

## 3. Alternativas Avaliadas
1. **Neon PostgreSQL + Drizzle ORM (`drizzle-kit` migrations SQL) + `@neondatabase/serverless` (Pool WebSocket/TCP pooled).**
2. **Neon PostgreSQL + Prisma ORM.**
3. **Banco NoSQL gerenciado (Firestore / MongoDB Atlas).**

## 4. Decisão
Adotar **Neon PostgreSQL 16+** com **Drizzle ORM + `drizzle-kit`**, utilizando `DATABASE_URL` (endpoint pooled) em runtime e `DATABASE_URL_UNPOOLED` (conexão direta) exclusivamente para migrations.

## 5. Justificativa
- PostgreSQL entrega `UNIQUE NULLS NOT DISTINCT`, `CHECK` constraints, `ON DELETE RESTRICT`, CTEs recursivas, `pg_trgm` e FTS em português nativamente — muito superior a NoSQL para árvores e roll-ups transacionais.
- Drizzle oferece controle explícito do SQL gerado (essencial para `topic_node_closure` e `COUNT(DISTINCT)`), bundle reduzido para cold starts na Vercel e migrations SQL legíveis em PR.
- Neon Database Branching habilita bancos isolados por Preview Deployment na Vercel.

## 6. Consequências
- Migrations exigem revisão cuidadosa de compatibilidade (Expand-and-Contract).
- Valores numéricos de pontuação usam `NUMERIC(8,4)` evitando imprecisão binária.

## 7. Riscos
- Cold start no scale-to-zero do plano gratuito do Neon (300ms–1s) e esgotamento de conexões se `DATABASE_URL_UNPOOLED` for usada por engano em runtime. **Mitigação:** validação estrita das env vars no startup e uso de `<Suspense>`/skeletons.
