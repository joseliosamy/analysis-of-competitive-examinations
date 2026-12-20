# Plano de Implementação Detalhado — `IMPLEMENTATION_ROADMAP.md`

Este plano traduz toda a arquitetura do Marco 2 na sequência oficial de **9 marcos de implementação**, respeitando estritamente as dependências técnicas e sem executar código prematuramente.

```mermaid
flowchart LR
    M1["1. Fundacao\ne Ambientes"] --> M2["2. DB, Auth\ne Seguranca"]
    M2 --> M3["3. Taxonomia\nHierarquica"]
    M3 --> M4["4. Contrato JSON\ne Importacao"]
    M4 --> M5["5. Motor de\nAvaliacao e Analise"]
    M5 --> M6["6. Dashboard\ne Materias"]
    M6 --> M7["7. Historico e\nComparacao"]
    M7 --> M8["8. Testes, Seguranca\ne Performance"]
    M8 --> M9["9. Publicacao\nProducao"]
```

---

## Etapa de Implementação 1 — Fundação Técnica e Ambientes (Marco 3 do Projeto)
- **Objetivo:** Inicializar o projeto Next.js + TypeScript + Tailwind + shadcn/ui + Design Tokens + App Shell responsivo + CI/CD básico no GitHub e Preview na Vercel.
- **Pré-requisitos:** Aprovação da arquitetura do Marco 2; projeto Vercel e Neon criados.
- **Módulos envolvidos:** Infraestrutura base, `components/ui`, `components/layout`.
- **Arquivos/áreas afetadas:** `package.json`, `tsconfig.json`, `.nvmrc`, `.gitignore`, `.gitattributes`, `.env.example`, `next.config.ts`, `src/app/layout.tsx`, `src/app/(public)/*`, `src/app/(app)/layout.tsx`, `src/styles/tokens.css`, `.github/workflows/ci.yml`.
- **Decisões necessárias:** Confirmação da versão LTS do Node (`22.x`) e conexão do repositório na Vercel.
- **Entregáveis:** Scaffold funcional, Design Tokens configurados, App Shell responsivo (sidebar `1440px`, drawer `768px`/`390px`), `GET /api/health`, pipeline CI verde.
- **Critérios de aceite:** `AC-NFR-04` (shell), `AC-NFR-08` (headers `noindex`), `AC-NFR-09` (`.gitignore`), `AC-NFR-13` (CI).
- **Testes esperados:** Build + lint + typecheck + **primeira inspeção visual obrigatória no navegador (`/browser`)** em `1440px`, `768px` e `390px`.
- **Riscos:** Divergência de Node `v26` local vs `22 LTS` na Vercel (`TD-03`).
- **Dependências:** Nenhuma técnica (marco inicial de código).
- **Definição de pronto:** CI verde, Preview na Vercel respondendo, screenshots das 3 resoluções sem erros de console.

---

## Etapa de Implementação 2 — Banco de Dados, Autenticação e Segurança
- **Objetivo:** Conectar Drizzle ORM ao Neon PostgreSQL, aplicar migrations do modelo completo (`DATA_MODEL.md`), implementar Better Auth e o CRUD base de Provas e Questões.
- **Pré-requisitos:** Etapa 1 concluída; variáveis `DATABASE_URL`, `DATABASE_URL_UNPOOLED` e `BETTER_AUTH_SECRET` configuradas.
- **Módulos envolvidos:** `server/db`, `authentication`, `exams`, `questions`.
- **Arquivos/áreas afetadas:** `src/server/db/schema/*`, `drizzle/*` (migrations), `src/server/auth/*`, `src/middleware.ts`, `src/modules/authentication/*`, `src/modules/exams/*`, `src/modules/questions/*`, telas `/login`, `/register`, `/exams`.
- **Decisões necessárias:** Ativar extensões `pg_trgm` e `pgcrypto` (se aplicável) na migration inicial no Neon.
- **Entregáveis:** Schema completo migrado no Neon, cadastro/login/logout, `requireUser()`, isolamento `user_id`, CRUD de Provas (`UF-A`), CRUD manual de Questões (`UC-08`) e exclusão segura (`UC-10`).
- **Critérios de aceite:** `AC-001`–`AC-003`, `AC-005`–`AC-008`, `AC-010`, `AC-011`, `AC-013`, `AC-NFR-06`, `AC-NFR-10`, `AC-NFR-11`, `AC-NFR-14`.
- **Testes esperados:** Integração SQL de constraints + testes anti-IDOR entre 2 usuários + E2E login/cadastro de prova + inspeção visual `/browser`.
- **Riscos:** Uso acidental de conexão unpooled em runtime serverless.
- **Dependências:** Etapa 1.
- **Definição de pronto:** Migrations aplicadas em dev/preview, isolamento multi-tenant provado por teste automatizado e fluxo de provas funcional.

---

## Etapa de Implementação 3 — Taxonomia Hierárquica Dinâmica
- **Objetivo:** Implementar a árvore de profundidade ilimitada (`subjects`, `topic_nodes`, `topic_node_closure`) com todas as operações seguras e tela dedicada `/taxonomy`.
- **Pré-requisitos:** Etapa 2 concluída.
- **Módulos envolvidos:** `taxonomy`, `components/domain/TaxonomyTree`.
- **Arquivos/áreas afetadas:** `src/modules/taxonomy/*`, `src/app/(app)/taxonomy/*`, `src/components/domain/taxonomy-tree.tsx`.
- **Decisões necessárias:** Nenhuma (algoritmos fechados em `TAXONOMY_ARCHITECTURE.md`).
- **Entregáveis:** Criação de matérias e ramos de profundidade arbitrária, renomeação, movimentação anti-ciclo, mesclagem (`merge`), exclusão protegida, nós homônimos independentes, filtro de categorias vazias e busca com caminho completo.
- **Critérios de aceite:** `AC-019`–`AC-023`, `AC-039` (parte taxonomia).
- **Testes esperados:** Unitários de normalização + Integração SQL (5+ níveis, homônimos, bloqueio de ciclo, bloqueio `ON DELETE RESTRICT`, `merge` preservando questões e `topic_node_closure` consistente) + inspeção visual `/browser`.
- **Riscos:** Desalinhamento da `topic_node_closure` em operações de `move`/`merge` — mitigado por testes exaustivos em transação ACID.
- **Dependências:** Etapa 2.
- **Definição de pronto:** Todas as operações de árvore testadas contra Neon e tela `/taxonomy` aprovada nas 3 resoluções.

---

## Etapa de Implementação 4 — Contrato JSON v1 e Pipeline de Importação
- **Objetivo:** Implementar o contrato JSON v1 (Zod + JSON Schema + Prompt Mestre copiável), as 9 camadas de validação, tela de prévia interativa com resolução de categorias desconhecidas e commit transacional em lote.
- **Pré-requisitos:** Etapas 2 e 3 concluídas.
- **Módulos envolvidos:** `imports`, `taxonomy`, `exams`, `questions`, `assessment` (resumo preliminar).
- **Arquivos/áreas afetadas:** `docs/contracts/exam-import-v1.schema.json`, `src/modules/imports/*`, `src/app/api/imports/preview/route.ts`, `src/app/api/imports/commit/route.ts`, `src/app/(app)/imports/*`.
- **Decisões necessárias:** Validação final dos textos do Prompt Mestre para ChatGPT/Gemini.
- **Entregáveis:** Upload/cola de JSON, validação em 9 camadas, detecção de hash duplicado, sugestões `pg_trgm` para categorias desconhecidas, prévia interativa, bulk insert ACID, modo `UPDATE_EXISTING` (importação corrigida) e histórico de lotes.
- **Critérios de aceite:** `AC-025`–`AC-030`, `AC-NFR-02`, `AC-NFR-07`, `AC-NFR-10`, `AC-NFR-11`, `AC-NFR-14`.
- **Testes esperados:** Unitários das 9 camadas + Integração com rollback forçado + benchmark com 200 questões (< 3 s) + testes negativos (2 MB, XSS, duplicatas) + E2E Playwright `UF-B`.
- **Riscos:** Timeout serverless se inserção não usar bulk insert; fragmentação taxonômica se UX de resolução for confusa.
- **Dependências:** Etapas 2 e 3.
- **Definição de pronto:** Importação realista de 120–200 questões concluída ponta a ponta com prévia, resolução de categorias e rollback comprovado.

---

## Etapa de Implementação 5 — Motor de Avaliação, Reprocessamento e Edição Controlada
- **Objetivo:** Consolidar o `AssessmentEngine` completo (regras por prova, pesos por matéria/questão, políticas de anulada), edição controlada de questões (`UF-E`) e trilha de auditoria (`audit_events`).
- **Pré-requisitos:** Etapas 2 e 4 concluídas.
- **Módulos envolvidos:** `assessment`, `questions`, `exams`, `server/audit`.
- **Arquivos/áreas afetadas:** `src/modules/assessment/*`, `src/server/audit/*`, `src/app/(app)/exams/[id]/*`, `src/app/(app)/settings/*`.
- **Decisões necessárias:** Nenhuma (fórmulas e 8 testes fechados em `BUSINESS_RULES.md`).
- **Entregáveis:** Motor puro com 11 indicadores, tratamento rigoroso de denominador zero, presets de pontuação (`FR-004`), pesos por matéria (`FR-018`), edição controlada de gabarito/resposta/anulação/classificação com recálculo automático e visualização da trilha `audit_events`.
- **Critérios de aceite:** `AC-004`, `AC-012`, `AC-014`–`AC-018`, `TC-MATH-01`–`08`, `AC-NFR-12`.
- **Testes esperados:** Cobertura Vitest ≥ 90% em `src/modules/assessment/` validando todos os `TC-MATH-01`–`08` + E2E `UF-E`.
- **Riscos:** Erro de arredondamento binário — mitigado usando aritmética decimal exata.
- **Dependências:** Etapas 2 e 4.
- **Definição de pronto:** 100% dos 8 cenários conceituais verdes e edição controlada refletindo imediatamente nas métricas.

---

## Etapa de Implementação 6 — Dashboard Geral e Painéis Expansíveis por Matéria
- **Objetivo:** Construir o `AnalyticsService`, o Dashboard Geral (`/dashboard`), os painéis expansíveis recursivos por matéria (`/subjects`) e a busca/filtragem combinada (`SearchService`).
- **Pré-requisitos:** Etapas 3, 4 e 5 concluídas.
- **Módulos envolvidos:** `analytics`, `search`, `components/charts`, `components/domain`.
- **Arquivos/áreas afetadas:** `src/modules/analytics/*`, `src/modules/search/*`, `src/app/api/search/route.ts`, `src/app/(app)/dashboard/*`, `src/app/(app)/subjects/*`.
- **Decisões necessárias:** Nenhuma.
- **Entregáveis:** KPIs gerais, ranking de matérias críticas/melhores, painel de erros recorrentes (`FR-036`), painéis expansíveis recursivos com roll-up deduplicado até qualquer profundidade, `FilterBar` sincronizada na URL, busca PostgreSQL (FTS + `pg_trgm`) e todos os 8 estados de UI (`FR-034`).
- **Critérios de aceite:** `AC-031`, `AC-032`, `AC-034`, `AC-036`–`AC-039`, `AC-NFR-01`, `AC-NFR-03`.
- **Testes esperados:** Integração SQL de roll-up sem dupla contagem + E2E `UF-C` e `UC-07` + inspeção visual `/browser` em `1440px`, `768px`, `390px`.
- **Riscos:** Queries N+1 ou poluição visual em árvores profundas no mobile (`390px`).
- **Dependências:** Etapas 3, 4 e 5.
- **Definição de pronto:** Números do dashboard 100% aderentes ao motor, árvore recursiva fluida e aprovada nas 3 resoluções.

---

## Etapa de Implementação 7 — Histórico, Evolução Temporal e Comparação de Provas
- **Objetivo:** Implementar o módulo `history` com linha do tempo evolutiva, gráficos de tendência e comparador de 2 a 4 provas heterogêneas (`/history` e `/history/compare`).
- **Pré-requisitos:** Etapa 6 concluída.
- **Módulos envolvidos:** `history`, `analytics`, `components/charts`.
- **Arquivos/áreas afetadas:** `src/modules/history/*`, `src/app/(app)/history/*`, `src/components/charts/evolution-chart.tsx`, `src/components/charts/comparison-chart.tsx`.
- **Decisões necessárias:** Nenhuma.
- **Entregáveis:** Listagem histórica paginada e filtrável, gráfico cronológico de evolução (`takenAt`), comparador lado a lado por matéria/assunto com delta em `p.p.`, células `—` em matérias ausentes e pontuação líquida contextualizada.
- **Critérios de aceite:** `AC-033`, `AC-035`, `BR-021`.
- **Testes esperados:** Integração de comparação entre provas de bancas/tamanhos distintos + E2E `UF-D` + inspeção visual `/browser`.
- **Riscos:** Confusão visual entre `%` e pontos absolutos — mitigado por separação visual clara e tooltips explícitos.
- **Dependências:** Etapa 6.
- **Definição de pronto:** Comparador funcional com provas heterogêneas e gráfico temporal responsivo aprovado.

---

## Etapa de Implementação 8 — Testes E2E Completos, Hardening de Segurança, Acessibilidade e Performance
- **Objetivo:** Fechar toda a cobertura E2E Playwright, executar benchmark de carga (10.000 questões), auditoria WCAG 2.2 AA (`axe-core`) e hardening de segurança.
- **Pré-requisitos:** Etapa 7 concluída.
- **Módulos envolvidos:** Todos os 9 módulos.
- **Arquivos/áreas afetadas:** `tests/e2e/*`, `tests/integration/*`, `scripts/seed-benchmark.ts`, ajustes finos de índices/acessibilidade/headers.
- **Decisões necessárias:** Nenhuma.
- **Entregáveis:** Suíte Playwright cobrindo `UF-A`–`UF-E` e os 6 cenários visuais nas 3 resoluções, relatório `EXPLAIN ANALYZE` sob 10.000 questões (`p95 <= 500 ms`), zero violações críticas `axe-core` e verificação de headers/CSP/rate limit.
- **Critérios de aceite:** `AC-NFR-01` a `AC-NFR-14` validados integralmente.
- **Testes esperados:** Bateria completa CI + regressão visual + teste de penetração básica (IDOR, XSS, DoS de upload).
- **Riscos:** Descoberta de lentidão em query específica sob carga — mitigado com tempo dedicado a tuning de índices nesta etapa.
- **Dependências:** Etapa 7.
- **Definição de pronto:** 100% dos checks automatizados verdes e zero bugs P0/P1 abertos.

---

## Etapa de Implementação 9 — Publicação em Produção e Operação
- **Objetivo:** Publicar o MVP em produção na Vercel conectado à branch `production` do Neon PostgreSQL com monitoramento, backup e documentação operacional.
- **Pré-requisitos:** Etapa 8 concluída e aprovada.
- **Módulos envolvidos:** DevOps / Operação.
- **Arquivos/áreas afetadas:** Configurações de produção Vercel/Neon, `README.md` raiz atualizado, runbook de deploy/rollback.
- **Decisões necessárias:** Domínio customizado (se aplicável) e políticas de retenção PITR no plano Neon.
- **Entregáveis:** Migrations aplicadas em produção, deploy oficial verde na Vercel, smoke test autenticado em produção (com conta de teste isolada), verificação de `robots.txt` / `X-Robots-Tag: noindex, nofollow` e confirmação de backup ativo no Neon.
- **Critérios de aceite:** Aplicação acessível em HTTPS, zero erros em logs, `GET /api/health` = `200 OK`, privacidade de indexação confirmada.
- **Testes esperados:** Smoke tests de produção + verificação de headers HTTP e SSL.
- **Riscos:** Configuração incorreta de env vars de produção — mitigado por checklist pré-deploy e validação de schema de env vars no startup (`src/server/env.ts`).
- **Dependências:** Etapa 8.
- **Definição de pronto:** MVP publicado em produção, estável, monitorado e pronto para evolução *Could Have* (Marco 6+: reaplicação de provas, classificações secundárias e exportação de relatórios).
