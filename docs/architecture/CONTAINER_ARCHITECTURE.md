# Diagrama C4 Nível 2 — Arquitetura de Contêineres (`CONTAINER_ARCHITECTURE.md`)

## 1. Visão de Contêineres e Comunicação entre Camadas

```mermaid
flowchart TB
    USER["Candidato (Navegador Web)"]

    subgraph VERCEL["Vercel Runtime (Next.js App Router)"]
        MW["Middleware / Proxy de Seguranca\n(Protecao de rotas privadas + Headers HTTP + noindex)"]

        subgraph WEB["Contêiner Frontend (React + Tailwind + shadcn/ui)"]
            PUBLIC["Rotas Publicas\n(/, /login, /register)"]
            SHELL["App Shell Autenticado\n(Sidebar, Header, Breadcrumbs, FilterBar)"]
            VIEWS["Telas Analiticas e Operacionais\n(Dashboard, Materias, Provas, Importacao, Historico, Taxonomia, Configuracoes)"]
        end

        subgraph BACKEND["Contêiner Backend (Server-Only TypeScript)"]
            ENTRY["Camada de Entrada\n(Server Components + Server Actions + Route Handlers /api/*)"]
            AUTH["Modulo Better Auth\n(Sessoes, Cookies HttpOnly, requireUser)"]
            SERVICES["Camada de Servicos de Aplicacao\n(Orquestracao, Autorizacao, Transacoes)"]
            DOMAIN["Nucleo de Dominio Puro\n(AssessmentEngine, TaxonomyEngine, ImportValidator, AnalyticsCalculator)"]
            REPOS["Camada de Repositorios\n(Drizzle ORM + SQL/CTEs escopados por userId)"]
        end
    end

    subgraph NEON_CLOUD["Neon PostgreSQL"]
        POOLER["PgBouncer / Neon Pooler\n(DATABASE_URL - Runtime Serverless)"]
        DIRECT["Endpoint Direto\n(DATABASE_URL_UNPOOLED - Migrations)"]
        PG[("PostgreSQL 16+\n(Tabelas, Constraints, Indices GIN/B-Tree, Closure Table)")]
    end

    USER -->|"HTTPS"| MW
    MW --> PUBLIC
    MW --> SHELL
    SHELL --> VIEWS
    VIEWS <-->|"Server Actions / Fetch JSON / RSC Stream"| ENTRY
    ENTRY --> AUTH
    ENTRY --> SERVICES
    SERVICES --> DOMAIN
    SERVICES --> REPOS
    AUTH --> REPOS
    REPOS -->|"TLS WebSocket/Pooled"| POOLER
    POOLER --> PG
    DIRECT -.->|"drizzle-kit migrate (CI/CD)"| PG
```

---

## 2. Papel de Cada Contêiner

| Contêiner | Tecnologia | Responsabilidades Principais | Fronteira de Acesso |
| --- | --- | --- | --- |
| **Middleware de Segurança** | Next.js Middleware | Verifica presença de cookie de sessão em rotas `(app)/*`, redireciona não autenticados para `/login`, injeta `X-Robots-Tag: noindex, nofollow` e headers de segurança. | Executado antes da renderização; validação definitiva de sessão sempre repetida no servidor (`requireUser()`). |
| **Frontend (UI)** | React 19 + Next.js Client/Server Components + shadcn/ui | Renderização, formulários, navegação, estado visual local (expansão de árvore, modais, tabs), feedback de validação e exibição de gráficos. | **Nunca** acessa banco de dados ou regras secretas; recebe apenas DTOs já sanitizados e autorizados. |
| **Backend (Server-Only)** | TypeScript (`import 'server-only'`) | Autenticação, autorização por `userId`, validação Zod, execução do Motor de Avaliação, resolução de taxonomia, validação/commit de importações JSON e agregações analíticas. | Único contêiner com acesso a `DATABASE_URL` e `AUTH_SECRET`. |
| **Neon PostgreSQL** | PostgreSQL gerenciado | Integridade referencial, constraints de unicidade, transações ACID, busca textual (`pt-BR`) e armazenamento de dados do usuário. | Acessível apenas via TLS pelo backend (pooled) e CI de migrations (unpooled). |

---

## 3. Fluxo de Comunicação Entre Camadas

1. **Leituras de página (Dashboard, Detalhe da Prova, Taxonomia, Histórico):**
   - `Navegador` → `Server Component (App Router)` → `requireUser()` → `Service` → `Repository (Drizzle)` → `Neon PostgreSQL` → `DTO serializável` → `Client Components (gráficos/árvore)`.
2. **Mutações padrão de UI (Criar/editar/excluir prova, editar questão, gerenciar taxonomia):**
   - `Client Component` → `Server Action` → `requireUser()` + `Zod.safeParse()` → `Service (Transação ACID + Domain Engine)` → `revalidatePath/Tag` → resposta tipada `{ ok, data | error }`.
3. **Importação JSON (Upload de arquivo até 2 MB / Prévia / Confirmação) e buscas assíncronas:**
   - `Client Component` → `Route Handler (/api/imports/preview, /api/imports/commit, /api/search)` → `requireUser()` + validação de limite/schema → `ImportService` / `SearchService` → resposta JSON estruturada com códigos HTTP semânticos (`200`, `201`, `400`, `401`, `403`, `409`, `413`, `422`).
