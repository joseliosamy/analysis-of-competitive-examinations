# Análise de Provas e Simulados de Concursos Públicos

Plataforma web de diagnóstico analítico de desempenho em provas e simulados de concursos públicos, com suporte a importação JSON validada, taxonomia hierárquica de profundidade ilimitada e motor de avaliação configurável por banca.

## Stack Tecnológica

- **Aplicação:** Next.js (App Router) + React 19 + TypeScript (`strict: true`)
- **Estilização:** Tailwind CSS v4 + Design Tokens semânticos (WCAG 2.2 AA) + `lucide-react`
- **Banco de Dados & ORM:** Neon PostgreSQL + Drizzle ORM (`@neondatabase/serverless`)
- **Validação:** Zod
- **Testes:** Vitest (unitário e integração) + Playwright (E2E e visual responsivo)
- **Qualidade:** ESLint (flat config) + Prettier
- **Hospedagem & CI:** Vercel + GitHub Actions

## Requisitos de Ambiente Local

- **Node.js:** `22 LTS` (consulte `.nvmrc`)
- **npm:** `10+` *(no Windows PowerShell 5.1 com ExecutionPolicy restrita, utilize `npm.cmd`)*
- **Python:** `3.12` para o extrator de provas

## Início Rápido Local

```bat
npm.cmd ci
npm.cmd run dev:local
```

Use `npm.cmd ci` na primeira instalação. Em macOS e Linux, use `npm` no lugar de `npm.cmd`. O perfil local inicia a aplicação e o extrator. A aplicação fica em `http://localhost:3000`. Consulte o [guia de desenvolvimento local](docs/architecture/DESENVOLVIMENTO_LOCAL.md) para detalhes do banco, dos arquivos e dos testes de correção.

## Scripts Disponíveis

| Comando | Finalidade |
| --- | --- |
| `npm run dev:local` | Inicia Next.js, extrator Python e banco local para desenvolvimento |
| `npm run dev` | Inicia o servidor Next.js local |
| `npm run build` | Executa o build de produção |
| `npm run start` | Sobe o servidor de produção após build |
| `npm run lint` | Executa ESLint em todo o projeto |
| `npm run typecheck` | Executa `tsc --noEmit` em modo estrito |
| `npm run format` / `npm run format:check` | Formata ou valida formatação com Prettier |
| `npm run test` | Executa testes unitários e de integração (Vitest) |
| `npm run test:unit` | Executa apenas testes unitários |
| `npm run test:integration` | Executa apenas testes de integração |
| `npm run test:e2e` | Executa testes E2E no Playwright (`1440px`, `768px`, `390px`) |
| `npm run db:generate` / `npm run db:migrate` | Gera e aplica migrations Drizzle (a partir do Marco 4) |

## Variáveis de Ambiente

Consulte [`.env.example`](./.env.example) para a lista completa de variáveis públicas e privadas. Nunca versione `.env` ou `.env*.local` nem conecte desenvolvimento/preview ao banco de produção do Neon.

## Documentação do Projeto

- **Instruções permanentes:** [AGENTS.md](./AGENTS.md)
- **Marco 0 — Auditoria:** [docs/audit/README.md](./docs/audit/README.md)
- **Marco 1 — PRD e Regras de Negócio:** [docs/product/README.md](./docs/product/README.md)
- **Marco 2 — Arquitetura e ADRs:** [docs/architecture/README.md](./docs/architecture/README.md)
- **Marco 2 — UX/UI e Design System:** [docs/ux/README.md](./docs/ux/README.md)
- **Marco 3 — Fundação Técnica e Ambientes:** [docs/architecture/FOUNDATION_SETUP.md](./docs/architecture/FOUNDATION_SETUP.md)
