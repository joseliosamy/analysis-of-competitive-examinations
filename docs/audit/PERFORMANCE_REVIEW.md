# Auditoria de Performance — `PERFORMANCE_REVIEW.md`

## 1. Estado Atual de Performance

Como não há aplicação implementada no repositório (`0` páginas, `0` bundles, `0` queries), não foi possível coletar métricas reais de Lighthouse, Core Web Vitals, tamanho de bundle ou tempos de resposta.

Entretanto, com base na arquitetura planejada (**Next.js na Vercel + Neon PostgreSQL**) e nas características analíticas do domínio (**árvores hierárquicas de profundidade variável + centenas de questões por prova + dashboards comparativos**), já é possível mapear os principais gargalos prováveis e prevenir problemas arquiteturais caros de corrigir depois.

---

## 2. Gargalos Projetados e Recomendações Priorizadas

### P1 — Alto: Agregações Hierárquicas (Roll-up) em Árvores Profundas com Muitas Questões
- **Risco:** Calcular indicadores de cada nó da árvore por meio de múltiplas queries N+1 (uma query por assunto expandido ou por matéria) degradará severamente o tempo de carregamento do dashboard e multiplicará a latência sobre a rede Vercel ↔ Neon.
- **Recomendação:**
  - Buscar a árvore do usuário e seus agregados deduplicados (`COUNT(DISTINCT question_id)`) em **uma única query SQL** usando `taxonomy_closure` (ou CTE recursiva indexada) + agregação condicional `FILTER (WHERE ...)`.
  - Evitar trazer `statement` (enunciados longos) e `raw_payload` nas queries de listagem de provas e dashboard.

### P1 — Alto: Escrita em Lote na Importação JSON (100–200 Questões por Prova)
- **Risco:** Inserir questão por questão (`for ... await db.insert(...)`) em serverless contra o Neon gera 120–400 round-trips de rede sequenciais, podendo atingir timeout de função serverless ou deixar o fluxo de importação lento (> 10s).
- **Recomendação:**
  - Usar **bulk inserts** (`INSERT INTO ... VALUES (...), (...), ... RETURNING id`) dentro de uma única transação: 1 batch para novos nós de taxonomia (por nível), 1 batch para `questions`, 1 batch para `question_taxonomy_nodes`, 1 batch para `question_responses`.
  - Reduz 300+ round-trips para ~6–8 statements SQL (< 300ms).

### P1 — Alto: Esgotamento de Conexões e Cold Starts Serverless (Vercel + Neon)
- **Risco:** Conexões diretas não pooled em picos de navegação ou múltiplas requisições paralelas do dashboard podem gerar erro de limite de conexões no PostgreSQL.
- **Recomendação:**
  - Usar obrigatoriamente o endpoint **pooled** do Neon em runtime e `DIRECT_URL` apenas em migrations.
  - Consolidar carregamentos do dashboard via **React Server Components** com `Promise.all` (evitando waterfalls sequenciais) e `<Suspense>` para streaming progressivo dos gráficos e árvores.

### P2 — Médio: Ausência de Paginação no Banco de Questões e Histórico
- **Risco:** Um candidato ativo acumula facilmente 3.000–15.000 questões ao longo de 1 ano de preparação. Carregar todas as questões sem paginação travará a serialização JSON e o DOM.
- **Recomendação:**
  - Implementar paginação server-side (cursor-based ou offset paginado com limite padrão de 20–50 itens) desde a primeira versão da tela de questões e histórico de simulados.
  - Aplicar debounce (`300ms`) na barra de busca com atualização de `searchParams`.

### P2 — Médio: Renderização de Árvores Expansíveis e Gráficos no Client
- **Risco:** Renderizar centenas de nós de taxonomia expandidos simultaneamente ou bibliotecas pesadas de gráficos no bundle inicial infla o JavaScript enviado ao navegador (especialmente em mobile 390px).
- **Recomendação:**
  - Iniciar a árvore com nível 1 (Matérias) ou nível 2 recolhido por padrão, expandindo sob demanda com estado leve no cliente.
  - Em listas muito longas (> 200 linhas visíveis), usar virtualização (`@tanstack/react-virtual`).
  - Carregar gráficos interativos como Client Components leves recebendo dados já agregados do servidor (nunca enviar todas as questões brutas ao navegador para o frontend somar).

### P3 — Baixo: Cache e Revalidação
- **Recomendação:**
  - Usar `revalidateTag` / `revalidatePath` do Next.js escopado por usuário após mutações (importação de prova, edição de gabarito, movimentação de assunto), mantendo navegação rápida sem dados defasados.
  - Otimizar eventuais imagens/ativos estáticos com `next/image` e carregamento sob demanda.
