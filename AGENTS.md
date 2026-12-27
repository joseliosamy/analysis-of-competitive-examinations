# AGENTS.md — Instruções Permanentes do Projeto

> **Regra de leitura obrigatória:** Todas as sessões futuras de desenvolvimento devem começar lendo este arquivo (`AGENTS.md`) e a documentação relevante em `docs/audit/`, `docs/product/`, `docs/architecture/` e `docs/ux/`.

---

## 1. Objetivo e Visão do Produto

Plataforma web de **diagnóstico de aprendizagem para provas e simulados de concursos públicos** (`analysis-of-competitive-examinations`). Transforma resultados de provas em indicadores granulares por matéria, assunto e subassunto de profundidade ilimitada, permitindo acompanhar aproveitamento geral, precisão nas respondidas, pontuação líquida conforme regras de cada banca, erros recorrentes e evolução histórica.

- **Alimentação inicial (MVP):** Importação JSON validada produzida por IA externa (ChatGPT, Gemini ou similar). **Não integrar APIs diretas de IA no MVP.**
- **Público:** Uso individual privado com isolamento multi-tenant (`user_id`) pronto para múltiplos usuários.

## 2. Stack e Tecnologias Aprovadas (`ADR-001`)

| Camada | Tecnologia Oficial |
| --- | --- |
| Framework Full-Stack | Next.js (App Router, TypeScript `strict: true`) |
| Interface & Design System | React + Tailwind CSS + shadcn/ui (Radix UI) + `lucide-react` |
| Banco de Dados | Neon PostgreSQL (16+) |
| ORM & Migrations | Drizzle ORM + `drizzle-kit` (`@neondatabase/serverless`) |
| Autenticação | Better Auth (adapter Drizzle/PostgreSQL, scrypt, cookies HttpOnly) |
| Validação & Contratos | Zod |
| Testes | Vitest (unitário/integração) + Playwright (E2E/visual) |
| Qualidade | ESLint (flat config) + Prettier + `tsc --noEmit` |
| Hospedagem & CI/CD | GitHub + GitHub Actions + Vercel + Neon |

Não substituir tecnologias aprovadas sem justificativa técnica documentada em ADR.

## 3. Arquitetura Geral (`ADR-002`)

**Monólito Modular em Camadas** dentro do Next.js App Router:
- **Apresentação (`src/components/`, `src/app/`):** UI, formulários, navegação e estado visual. **Nunca** consulta o banco de dados diretamente nem contém regras matemáticas complexas.
- **Entrada (`Server Components`, `Server Actions`, `Route Handlers`):** Autenticação (`requireUser()`), validação Zod e revalidação (`revalidateTag`).
- **Serviços e Domínio (`src/modules/`):** Regras de negócio puras (`assessment` sem imports de React/Next/DB), orquestração transacional e repositórios escopados por `userId`.
- **Infraestrutura (`src/server/`):** Marcada com `import 'server-only'` (`env.ts`, `db/`, `auth/`, `audit/`).

## 4. Organização dos Módulos (`ADR-003`)

Módulos funcionais previstos em `src/modules/` formando grafo acíclico (DAG):
`authentication`, `exams`, `questions`, `taxonomy`, `imports`, `assessment`, `analytics`, `history`, `search`.

## 5. Regras de Negócio Principais (`docs/product/BUSINESS_RULES.md`)

1. **Cálculo exclusivo no backend (`BR-003`):** Nunca confiar em acertos ou pontuações pré-calculados pela IA externa.
2. **Estados canônicos (`ADR-007`):** `CORRECT`, `INCORRECT`, `BLANK`, `VOID`, `PENDING`.
3. **Sem confusão entre estados (`BR-001`, `BR-002`):** Questão em branco não é anulada; campo ausente no JSON não é em branco (gera `PENDING`).
4. **Anuladas (`BR-006`):** Política padrão `EXCLUDE_FROM_TOTAL`, suportando `AWARD_ALL` e `CUSTOM_POINTS` por prova.
5. **Denominador zero (`BR-008`):** Retornar `null` no backend e renderizar `—` (`N/A`) na interface; nunca `NaN`, `Infinity` ou `0%`.
6. **Taxonomia dinâmica (`BR-012`–`BR-015`):** Profundidade ilimitada e assimétrica (`subjects` + `topic_nodes` + `topic_node_closure`); IDs estáveis (UUID) permitindo nós homônimos; bloqueio de ciclos e de exclusão silenciosa (`ON DELETE RESTRICT`); roll-up deduplicado (`COUNT(DISTINCT exam_question_id)`).
7. **Importação JSON (`BR-017`–`BR-019`):** Validação em 9 camadas, prévia obrigatória, decisão explícita para categorias desconhecidas (mapear ou criar), gravação atômica ACID e detecção de duplicidade por `source_hash`.

## 6. Padrões de Programação

- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`.
- Proibido `any` (`@typescript-eslint/no-explicit-any: error`); usar `unknown` + Zod nas fronteiras.
- Não usar supressões (`@ts-ignore`, `eslint-disable`) para mascarar erros reais.
- Usar apenas Design Tokens semânticos (`src/styles/tokens.css`), nunca cores hardcoded avulsas; aplicar `tabular-nums` em indicadores numéricos.
- Sempre associar cor + ícone + rótulo textual nos estados de questão (WCAG 2.2 AA).

## 7. Estrutura do Repositório

```text
.
├── AGENTS.md                 # Instrucoes permanentes (este arquivo)
├── docs/
│   ├── audit/                # Marco 0 — Auditoria e evidencias
│   ├── product/              # Marco 1 — PRD, requisitos, regras e rastreabilidade
│   ├── architecture/         # Marco 2 — Arquitetura, modelo de dados, ADRs e roadmap
│   └── ux/                   # Marco 2 — UX/UI, telas, Design System e acessibilidade
├── src/
│   ├── app/                  # App Router (paginas, layout, /provas, /questoes, /desempenho, /notas-de-corte, /conta, /admin, /dashboard, /taxonomy, /imports, /exams, /history, /simulator, robots.ts, api/health, api/admin/*, api/processing-jobs/*, api/question-bank/*, api/taxonomy/*, api/imports/*, api/exams/*, api/analytics/*, api/history/*, api/simulator/*)
│   ├── components/           # Primitivos do Design System (ui/) e componentes de dominio (admin/, auth/, layout/, maintenance/, provas/, questoes/, results/, desempenho/, notas-de-corte/, taxonomy/, imports/, exams/, dashboard/, history/, simulator/)
│   ├── lib/                  # Utilitarios puros (cn, formatadores, theme, Result, auth-client)
│   ├── modules/              # Modulos funcionais (authentication/, exams/, taxonomy/, imports/, assessment/, analytics/, history/, cutoff-simulator/, question-bank/, maintenance/, processing/ [incl. classifier/], usage/)
│   ├── server/               # Codigo server-only (env.ts, db/ [incl. seeds/canonical-taxonomy.ts], auth/, audit/, security/, storage/)
│   └── styles/               # Design Tokens CSS
├── scripts/                  # Scripts auxiliares (seed-canonical-taxonomy.ts, backfill-qb-from-exams.ts)
├── services/
│   └── extractor/            # Microservico Python FastAPI (pdfplumber, OpenCV OMR, Pydantic v2, Dockerfile)
├── tests/
│   ├── unit/                 # Testes unitarios (Vitest)
│   ├── integration/          # Testes de integracao (Vitest)
│   └── e2e/                  # Testes E2E e smoke tests (Playwright)
├── drizzle/                  # Migrations SQL versionadas (0000_cultured_shotgun.sql .. 0012_noisy_peter_quill.sql)
```

## 8. Comandos de Desenvolvimento

> No Windows PowerShell 5.1 com ExecutionPolicy restrita, utilize `npm.cmd` (ou ajuste `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`). Versão recomendada de Node: **22 LTS** (`.nvmrc`).

- Instalar dependências: `npm install` (ou `npm.cmd install`)
- Servidor local: `npm run dev`
- Formatar código: `npm run format`
- Verificar formatação: `npm run format:check`

## 9. Comandos de Testes, Qualidade e Build

- Lint: `npm run lint`
- TypeScript: `npm run typecheck`
- Testes unitários: `npm run test:unit`
- Testes de integração: `npm run test:integration`
- Todos os testes Vitest: `npm run test`
- Testes E2E (Playwright): `npm run test:e2e`
- Build de produção: `npm run build`
- Migrations Drizzle (a partir do Marco 4): `npm run db:generate` / `npm run db:migrate`

## 10. Política de Variáveis de Ambiente

- Apenas `.env.example` (com valores fictícios) é versionado.
- `.env` e `.env*.local` são estritamente ignorados pelo `.gitignore`.
- `NEXT_PUBLIC_*` apenas para valores públicos (`NEXT_PUBLIC_APP_URL`).
- Variáveis privadas (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `CLASSIFIER_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_CLASSIFIER_MODEL`, `CLASSIFIER_BATCH_SIZE`) acessadas somente em `src/server/env.ts` (`import 'server-only'`).
- Nunca copiar credenciais de produção para desenvolvimento nem registrar segredos em logs, screenshots ou relatórios.

## 11. Regras de Segurança

- Verificação de sessão (`requireUser()`) e filtro obrigatório por `userId` em toda operação privada no servidor (anti-IDOR).
- Rotas privadas e `/api/*` retornam `X-Robots-Tag: noindex, nofollow`.
- Limites rígidos na importação JSON: `2 MB`, `300` questões por lote, `20` níveis por caminho, sanitização contra XSS.
- Security headers ativos em `next.config.ts` (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`).

## 12. Protocolo GitHub

- Antes de alterar arquivos: verificar `git status`, `git branch --show-current`, `git remote -v`, `git log`.
- Preservar integralmente modificações locais do usuário.
- Revisar `git diff` antes de commitar garantindo ausência de segredos.
- Commits claros em Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`).
- **Proibido `git push --force`, `git reset --hard`, `git clean -fd` ou commits vazios.**
- Nunca declarar push ou deploy concluído sem confirmação real.

## 13. Estratégia de Branches

- `main`: branch estável de produção (protegida).
- Branches de entrega: `feat/<escopo>`, `fix/<escopo>`, `docs/<escopo>`, `chore/<escopo>`.
- Integrar à `main` apenas quando lint, typecheck, testes, build e inspeção visual estiverem verdes.

## 14. Integração com Vercel e Neon

- Fluxo oficial: `GitHub → GitHub Actions CI → Vercel → Neon PostgreSQL`.
- Runtime serverless usa obrigatoriamente `DATABASE_URL` (endpoint **pooled** do Neon).
- Migrations usam `DATABASE_URL_UNPOOLED` (endpoint direto).
- Push no GitHub, Preview Deployment e Production Deployment são etapas distintas — verificar cada uma explicitamente.

## 15. Separação entre Ambientes

| Ambiente | Banco Neon | Finalidade |
| --- | --- | --- |
| **Local** | Branch `dev` (ou `.env.local`) | Desenvolvimento e testes locais |
| **Preview** | Branch isolada de Preview (PR) | Validação de funcionalidades |
| **Production** | Branch `production` | Dados reais da aplicação |

**Nunca** conectar ambiente Local, CI ou Preview ao banco de Produção.

## 16. Protocolo Obrigatório de Inspeção Visual

Toda entrega que inicie ou modifique interface exige inspeção real no navegador (não basta `npm run build`):
1. Iniciar o servidor local e confirmar que responde.
2. Abrir explicitamente no navegador (`/browser` ou Playwright como fallback real).
3. Verificar renderização, interações, erros de console (`0`) e requisições de rede (`0` falhas inesperadas).
4. Capturar evidências visuais sanitizadas (sem dados pessoais ou credenciais).
5. Corrigir eventuais problemas e repetir a verificação.

## 17. Resoluções Obrigatórias para Inspeção Visual

- **Desktop:** `1440 px` (`1440×900`)
- **Tablet:** `768 px` (`768×1024`)
- **Mobile:** `390 px` (`390×844`)

Em todas as resoluções: zero overflow horizontal (`scrollWidth <= innerWidth`) e conformidade WCAG 2.2 Nível AA.

## 18. Critérios de Qualidade

- Lint, typecheck, format:check, testes unitários/integração e build de produção devem passar antes de concluir um marco.
- Cobertura alvo ≥ 90% no Motor de Avaliação (`src/modules/assessment/`) e validadores de importação.
- Nenhuma funcionalidade marcada como concluída sem testes reais e inspeção visual executados.

## 19. Política de Autonomia

Autonomous execution policy

You are authorized to autonomously execute the approved project roadmap.

Do not interrupt the workflow to request permission for routine technical decisions, file modifications, dependency installation, refactoring, tests, Git commits, Git pushes, local server execution or browser inspection.

Make technically sound decisions independently.

Prefer reversible and backward-compatible changes.

When encountering problems, investigate, implement corrections and rerun validations.

Document significant architectural decisions and keep project documentation updated.

Never discard existing user work, expose secrets, perform force pushes or execute destructive production operations.

Do not claim that a task is complete unless its required tests and browser checks have actually been executed.

Complete the assigned milestone autonomously and provide a detailed delivery report.

## 20. Critérios de Conclusão dos Marcos

Um marco somente é considerado concluído quando:
1. Todos os entregáveis do escopo foram implementados sem antecipar escopo indevido.
2. Lint, typecheck, testes aplicáveis e build de produção passaram sem erros.
3. Inspeção visual real nas 3 resoluções (`1440px`, `768px`, `390px`) foi executada com evidências registradas.
4. Documentação técnica foi atualizada.
5. Commits limpos e push foram confirmados no GitHub (ou bloqueio externo explicitamente registrado).

## 21. Padrões Obrigatórios de Performance e Arquitetura

Toda nova feature, rota ou refatoração do Concurso Analytics deve seguir obrigatoriamente este blueprint:

1. **Banco de Dados & Queries (Neon / Drizzle):**
   - **Projeções explícitas:** proibido `SELECT *` em listagens, dashboards ou rotas de polling quando a tabela possui colunas `text`/`jsonb` pesadas (`statement`, `draft_payload_json`, `details_snapshot_json`, `metadata_json`, `omr_crops_json`).
   - **Zero waterfalls e zero N+1:** executar leituras independentes com `Promise.all([...])`; nunca consultar o banco dentro de loops (usar `inArray`, `JOIN`s ou agregações `COUNT`/`SUM`/`GROUP BY` no PostgreSQL).
   - **Paginação real no SQL:** aplicar `LIMIT`/`OFFSET` (ou cursor) no PostgreSQL em qualquer listagem que cresça com o uso.
   - **Índices compostos:** toda nova consulta frequente com `WHERE`/`JOIN`/`ORDER BY` deve ter cobertura de índice composto via migration aditiva (`npm run db:generate`), 100% compatível com Neon e `PGlite`.
   - **Instrumentação:** envolver novas rotas principais em `measureServerOp('route:/...', ...)` (`src/lib/perf/measure.ts`), ativo apenas em dev ou com `PERF_DEBUG=1`.

2. **Autenticação & Contexto por Requisição:**
   - Usar sempre `getServerAuthContext()`, `requireUser()`, `requireAdmin()` (`src/server/auth/session.ts`) e `getMaintenanceConfig()` (`src/modules/maintenance/service.ts`) — já deduplicados com `React.cache()` para evitar consultas repetidas entre `layout.tsx` e `page.tsx`.
   - Em Route Handlers, usar `requireApiUser()` / `requireApiAdmin()` (que paralelizam sessão e manutenção).

3. **Navegação, Streaming & Camada de Cache (`src/lib/cache/tags.ts`):**
   - Toda nova rota privada deve incluir `loading.tsx` com skeleton compatível com temas claro/escuro (sem salto de layout/CLS), `<Suspense>` granulares para blocos pesados e `prefetch={true}` nos links de navegação primária.
   - Leituras custosas e pouco mutáveis devem usar `cachedQuery(...)` com `CACHE_TAGS` e `buildTenantCacheKey(userId, ...)` — **isolamento estrito por `tenantId` é obrigatório** em toda chave/tag de dados privados; dados canônicos globais usam `global:*`.
   - Toda mutação (`POST`/`PATCH`/`DELETE`) deve chamar os helpers de invalidação (`invalidateTenantExamCache`, `invalidateTenantTaxonomyCache`, etc.), que utilizam `revalidateTag(tag, { expire: 0 })` (assinatura Next.js 16) para consistência imediata.
   - Dados em tempo real (ex.: polling de `processing_jobs`) permanecem fora do cache.
   - Tarefas secundárias não-transacionais (telemetria `UsageTelemetryService`, auditoria fora de transação) devem rodar via `runAfterResponse()` (`src/server/runtime/after.ts` — `next/server` `after()`).

4. **Interatividade, Re-renders & Bundle Cliente:**
   - Mutações disparadas por cliques frequentes devem aplicar **atualização otimista** (com rollback seguro em caso de erro) ou `useTransition` com estado `pending` bloqueando duplo clique.
   - Campos de busca e auto-save devem aplicar **debounce** (`400–600ms`) e cancelar requisições obsoletas com `AbortController`.
   - Listas com mais de `30` itens (ex.: grades de 50–120 questões) devem isolar linhas em componentes `React.memo` com callbacks estáveis (`useCallback`) e derivações memoizadas (`useMemo`).
   - Gráficos, modais avançados, visualizadores extensos e abas secundárias pesadas devem ser carregados sob demanda com `next/dynamic` e skeleton de altura equivalente.
   - **Estabilidade Global de Scroll (`0px` layout shift):**
     - Usar sempre `w-full` / `inset-x-0` em cabeçalhos fixos, barras globais e banners (proibido `100vw` / `w-screen` para layout).
     - Manter `scrollbar-gutter: stable;` e `overflow-x: clip;` no `html` (`src/app/globals.css`) e aplicar a classe `.scroll-stable` em qualquer painel interno com `overflow-y: auto` para evitar deslocamentos horizontais quando a barra de rolagem aparecer/desaparecer.
     - Validar abertura/fechamento de modais e transições entre telas curtas e longas garantindo `deltaX === 0px` no cabeçalho e no container principal.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
