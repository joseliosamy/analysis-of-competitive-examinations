# Arquitetura de Performance — `PERFORMANCE_ARCHITECTURE.md`

## 1. Metas Realistas e Mensuráveis para o MVP

| Dimensão | Meta Alvo (MVP) | Condição de Referência |
| --- | --- | --- |
| Carregamento de página (LCP) | ≤ 2,5 s | Desktop/4G rápido em Vercel Preview (warm DB) |
| Consultas do Dashboard e Roll-up | p95 ≤ 500 ms | Até 10.000 questões e 1.000 nós de taxonomia por usuário |
| Navegação/expansão na Árvore | < 100 ms | Interação client-side sobre árvore agregada já carregada |
| Renderização de gráficos | ≤ 300 ms | Recebendo séries já agregadas pelo servidor |
| Validação/Prévia de importação JSON | ≤ 1,5 s | Lote de 200 questões com 5 níveis de taxonomia |
| Persistência transacional de importação | ≤ 3,0 s | Bulk insert ACID de 200 questões no Neon |
| Listagens paginadas e busca | p95 ≤ 300 ms | 20–50 itens/página com índices GIN/B-Tree |

---

## 2. Técnicas Adotadas (Apenas Onde Justificadas)

| Técnica | Adoção no MVP? | Justificativa Concreta |
| --- | --- | --- |
| **React Server Components (RSC) + `<Suspense>`** | **Sim (Padrão)** | Elimina waterfalls de `useEffect` e evita enviar bibliotecas SQL/domínio ao navegador; `Promise.all` carrega KPIs, evolução e matérias em paralelo. |
| **Client Components Delimitados** | **Sim (Apenas folhas interativas)** | Restrito a formulários, `FilterBar`, `TaxonomyTree` (estado de expansão), `ChartContainer` (Recharts) e assistente de importação. |
| **Agregação SQL + `topic_node_closure`** | **Sim (Essencial)** | Substitui dezenas de queries N+1 por 1 query única com `COUNT(DISTINCT eq.id)` e índices compostos. |
| **Bulk Inserts na Importação** | **Sim (Essencial)** | Evita 200–400 round-trips sequenciais Vercel ↔ Neon, reduzindo para ~6–8 statements em transação única. |
| **Paginação Server-Side** | **Sim (Obrigatória)** | Impede serialização de milhares de questões em `/exams/[id]`, `/history` e `/questions` (20–50 itens/página). |
| **Debounce na Busca (`300ms`)** | **Sim** | Evita rajadas de requisições em `/api/search` enquanto o usuário digita. |
| **Cache Next.js (`revalidateTag`)** | **Sim (Leve, por `userId`)** | Reaproveita leituras analíticas entre trocas rápidas de abas, sempre invalidado imediatamente após qualquer mutação. |
| **Virtualização de Lista (`@tanstack/react-virtual`)** | **Sob demanda** | Ativar apenas se a árvore expandida ultrapassar > 200 linhas simultâneas visíveis em tela (não adicionar complexidade antes disso). |
| **Redis / Materialized Views / Elastic** | **Não no MVP** | Desnecessários para o volume alvo (`<= 20.000` questões/usuário); só justificados se métricas reais de produção indicarem gargalo sustentado. |
| **Memoização React (`useMemo`/`memo`)** | **Pontual** | Usar apenas na transformação de séries de gráficos e filtragem client-side da árvore quando perfilado. |
