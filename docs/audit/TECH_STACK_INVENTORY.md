# Inventário Tecnológico — `TECH_STACK_INVENTORY.md`

## 1. Stack Efetivamente Encontrada no Repositório

Conforme comprovado na inspeção de arquivos (`0` arquivos fora de `.git`), **nenhuma stack de aplicação foi instalada ou configurada ainda**.

| Categoria | Encontrado no Repositório | Observação |
| --- | --- | --- |
| Framework Frontend / Full-stack | Nenhum | Ausência de `package.json` |
| Linguagem / Compilador | Nenhum | Ausência de `tsconfig.json` / arquivos `.ts`/`.js` |
| Gerenciador de Pacotes / Lockfile | Nenhum | Sem `package-lock.json`, `pnpm-lock.yaml` ou `yarn.lock` |
| ORM / Query Builder | Nenhum | Sem Drizzle, Prisma ou driver SQL |
| Banco de Dados | Nenhum configurado | Alvo previsto: Neon PostgreSQL |
| Autenticação | Nenhuma | Sem Auth.js, Clerk, Lucia ou Supabase Auth |
| UI / Design System / CSS | Nenhum | Sem Tailwind, shadcn/ui ou CSS modules |
| Gráficos / Visualização | Nenhum | Sem Recharts, Tremor, ECharts ou Chart.js |
| Formulários / Validação | Nenhum | Sem React Hook Form, Zod ou Valibot |
| Testes (Unit / Integration / E2E) | Nenhum | Sem Vitest, Jest ou Playwright |
| CI/CD / Deploy | Nenhum | Sem `vercel.json` ou `.github/workflows/` |

### Ferramentas Disponíveis no Ambiente Local

| Ferramenta | Versão | Status |
| --- | --- | --- |
| Node.js | `v26.15.1` | Instalado (atenção à paridade com runtime LTS da Vercel) |
| npm | `11.21.3` | Instalado (funcional via `npm.cmd`; `npm.ps1` bloqueado pela ExecutionPolicy do PowerShell) |
| Git | `2.56.1.windows.2` | Instalado (sem `user.name`/`user.email` configurados) |
| pnpm / yarn / bun | — | Não instalados |

---

## 2. Avaliação da Infraestrutura Prevista: Vercel + Neon PostgreSQL

O contexto do produto indica **Vercel** para hospedagem e **Neon PostgreSQL** para persistência, sujeito à confirmação técnica desta auditoria.

### Veredito: **ALTAMENTE ADEQUADO (Aprovado com Ressalvas Operacionais)**

#### Por que Neon PostgreSQL é excelente para este domínio

1. **Hierarquia dinâmica de profundidade variável:** PostgreSQL oferece suporte nativo de primeira classe a **CTEs recursivas (`WITH RECURSIVE`)**, extensão **`ltree`** (caminhos hierárquicos indexáveis com GiST), **índices parciais** (cruciais para unicidade com `parent_id IS NULL`), **transações ACID completas** e **agregações analíticas (`FILTER (WHERE ...)`, window functions)**. Bancos NoSQL (como Firestore ou MongoDB) tornariam a agregação bottom-up e a integridade referencial de renomeação/movimentação de subárvores significativamente mais frágeis.
2. **Busca avançada nativa:** PostgreSQL oferece **Full-Text Search em português** (`to_tsvector('portuguese', ...)`) e extensão **`pg_trgm`** (busca fuzzy/trigram) diretamente no banco, eliminando a necessidade de pagar ou operar Elasticsearch/Algolia no MVP.
3. **Database Branching:** O Neon permite criar branches isoladas de banco para PRs/Preview Deployments na Vercel, acelerando QA e evitando qualquer risco sobre dados de produção.
4. **Custo e escala serverless:** Scale-to-zero e cobrança por uso ajustam-se bem à fase de MVP e validação de produto.

#### Ressalvas Operacionais Importantes (Vercel + Neon)

1. **Connection Pooling obrigatório:** Em ambientes serverless (Vercel Functions), abrir conexões TCP diretas por requisição esgota o pool rapidamente. É obrigatório usar o **pooler do Neon (`-pooler` na connection string)** ou o driver serverless `@neondatabase/serverless` (HTTP/WebSockets), reservando a conexão direta (`DIRECT_URL`) exclusivamente para execução de migrations.
2. **Cold starts do Neon:** No plano gratuito/scale-to-zero, a primeira query após inatividade pode levar 300ms–1s. A UI deve implementar skeletons/loading states limpos e evitar waterfalls sequenciais de queries no servidor.
3. **Transações em importações JSON:** O driver HTTP puro do Neon não suporta transações interativas multi-statement arbitrárias da mesma forma que WebSocket/TCP pooled. Para importação atômica de provas (prova + questões + classificação + respostas + log de importação), deve-se usar **Neon WebSocket pool (`Pool` de `@neondatabase/serverless`)** ou driver `postgres`/`pg` sobre o endpoint pooled do Neon.

---

## 3. Stack Recomendada para o Marco 1

Como o repositório está vazio, há a oportunidade de escolher uma stack moderna, coesa, de baixa fricção na Vercel e com forte tipagem ponta a ponta:

| Camada | Recomendação Principal | Alternativa Viável | Justificativa Técnica |
| --- | --- | --- | --- |
| Framework Full-stack | **Next.js (App Router, versão LTS estável)** + React + **TypeScript (`strict: true`)** | — | Integração nativa com Vercel, Server Components para dashboards com menos JS no cliente, Route Handlers + Server Actions para mutações e ingestão |
| Banco de Dados | **Neon PostgreSQL** | — | Validado acima: CTEs recursivas, `ltree`, `pg_trgm`, FTS em português, ACID, branching |
| ORM & Migrations | **Drizzle ORM + `drizzle-kit`** | Prisma ORM | SQL transparente (crítico para CTEs recursivas, `ltree` e agregações analíticas sem abstrações pesadas), bundle leve para serverless e migrations SQL versionadas explícitas |
| Validação & Contratos | **Zod** | Valibot | Essencial para o contrato JSON de importação (validação estrutural, mensagens de erro amigáveis por caminho de campo, inferência automática de tipos TS) |
| Autenticação | **Auth.js (NextAuth v5)** ou **Better Auth** (com adapter Drizzle/PostgreSQL) | Clerk (se priorizar menor tempo de setup) | Controle total sobre a tabela `users` no PostgreSQL e chaves estrangeiras diretas (`user_id`), sem lock-in tarifário cedo; Clerk é alternativa rápida se quiser UI pronta de login desde o dia 1 |
| Estilização & UI | **Tailwind CSS + shadcn/ui (Radix UI)** | — | Componentes acessíveis (WCAG), totalmente customizáveis (sem caixa-preta), ótimo para árvores expansíveis, drawers, diálogos de confirmação de importação e tabelas densas |
| Tabelas & Dados | **TanStack Table (`@tanstack/react-table`)** | — | Ordenação, filtros combinados, expansão hierárquica e paginação limpa |
| Gráficos | **Recharts** (via shadcn Charts) | Apache ECharts | Integração direta com design tokens do shadcn/ui, leve, responsivo e cobre séries temporais (evolução), barras horizontais (desempenho por matéria) e comparativos |
| Formulários | **React Hook Form + `@hookform/resolvers/zod`** | — | Reutiliza os mesmos schemas Zod do backend, boa performance em formulários grandes |
| Testes Unitários/Integração | **Vitest** | — | Rápido, nativo ESM/TS; essencial para testar exaustivamente o Assessment Engine (regras de banca) e cálculos de roll-up da taxonomia |
| Testes E2E & Visuais | **Playwright** | — | Valida fluxos reais (importação JSON → prévia → confirmação → dashboard) em 1440px, 768px e 390px |
| Qualidade de Código | **ESLint (flat config) + Prettier + `tsc --noEmit`** | Biome | Padronização automática e bloqueio de regressões no CI |

> **Nota sobre dependência de IA:** Conforme requisito explícito do produto, **nenhum SDK de IA (OpenAI, Gemini, Anthropic, Vercel AI SDK)** deve ser instalado no MVP. A ingestão é estritamente orientada a contrato JSON validado.
