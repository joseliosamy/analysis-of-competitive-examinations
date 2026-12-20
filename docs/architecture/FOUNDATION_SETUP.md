# Fundação Técnica e Configuração de Ambientes — Marco 3 (`FOUNDATION_SETUP.md`)

Este documento registra a configuração real entregue e validada no **Marco 3 (Fundação Técnica e Ambientes)**, alinhada à arquitetura do Marco 2 (`ADR-001` a `ADR-014`).

## 1. Estrutura Base e Decisões Técnicas Aplicadas

- **Configuração do projeto:** `package.json`, `package-lock.json`, `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `next.config.ts` (security headers + `noindex` em `/api/*`), `postcss.config.mjs`, `eslint.config.mjs` (ESLint 9 flat config nativa do Next.js 16), `.prettierrc`, `.prettierignore`, `.gitignore`, `.gitattributes` (LF), `.nvmrc` (`22`), `vercel.json` e `drizzle.config.ts`.
- **Atualizações de segurança nas dependências:** Adotadas versões corrigidas de produção (`next@^16.5.3`, `drizzle-orm@^0.45.4`, `zod@^4.6.7`), resultando em **`0` vulnerabilidades de produção** em `npm audit --omit=dev`.
- **Fontes self-hosted offline:** Adotados `@fontsource-variable/inter` e `@fontsource-variable/jetbrains-mono` para garantir builds 100% determinísticos e independentes de acesso externo a `fonts.googleapis.com` durante o build.
- **Bundler `--webpack` em `dev` e `build`:** O ambiente Windows com Node `v26.15.1` apresentou timeout de loopback TCP (`127.0.0.1`) no child-process do Turbopack para PostCSS. Os scripts `dev` e `build` foram configurados com `--webpack`, garantindo compilação estável tanto local (Windows) quanto em CI/Vercel (Linux).
- **Variáveis de ambiente e segurança:** `.env.example` (somente placeholders), `.env.local` (ignorado pelo Git), `src/server/env.ts` (validação Zod `server-only`), `src/app/robots.ts` bloqueando rotas privadas.
- **Preparação do Neon + Drizzle:** `src/server/db/index.ts` (`@neondatabase/serverless` Pool + `drizzle-orm/neon-serverless` + `checkDatabaseHealth()`) e `src/server/db/schema/index.ts` (pronto para as tabelas do Marco 4).
- **Endpoint de saúde:** `src/app/api/health/route.ts` retornando status da aplicação e configuração do banco sem vazar credenciais (`X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`).
- **Base visual (Design System):** `src/styles/tokens.css` (Light + Dark Mode WCAG 2.2 AA), `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx` e primitivos `src/components/ui/{button,card,badge}.tsx`.
- **Testes automatizados e CI:** `vitest.config.ts`, `playwright.config.ts`, `tests/unit/*`, `tests/integration/health.test.ts`, `tests/e2e/smoke.spec.ts` e `.github/workflows/ci.yml`.
- **Instruções permanentes:** `AGENTS.md` e `README.md`.

## 2. Verificações Executadas

- `npm.cmd run format:check` — **Passou** (0 divergências)
- `npm.cmd run lint` — **Passou** (0 erros, 0 warnings)
- `npm.cmd run typecheck` — **Passou** (`tsc --noEmit`, 0 erros)
- `npm.cmd run test` — **Passou** (3 arquivos, 9/9 testes: 8 unitários + 1 integração)
- `npm.cmd run build` — **Passou** (Next.js 16.5.3 webpack, rotas `/`, `/_not-found`, `/api/health`, `/robots.txt`)
- `npm.cmd run test:e2e` — **Passou** (6/6 testes Playwright em `1440px`, `768px` e `390px`)
- `npm.cmd audit --omit=dev` — **Passou** (`0` vulnerabilidades de produção)

## 3. Evidências da Inspeção Visual (Playwright Fallback)

O subagente `/browser` não pôde conectar ao Chrome local (`DevToolsActivePort` ausente); conforme protocolo, foi executada inspeção visual real com Playwright Chromium contra `http://localhost:3000`:
- Desktop `1440×900`: [desktop-1440.png](../audit/evidence/marco-3/desktop-1440.png) (`scrollWidth = 1440`, `0` erros console/rede)
- Tablet `768×1024`: [tablet-768.png](../audit/evidence/marco-3/tablet-768.png) (`scrollWidth = 768`, `0` erros console/rede)
- Mobile `390×844`: [mobile-390.png](../audit/evidence/marco-3/mobile-390.png) (`scrollWidth = 390`, `0` erros console/rede; ajuste aplicado para manter o cabeçalho em linha única limpa)

## 4. Procedimento de Conexão com Neon PostgreSQL e Vercel

1. **Neon PostgreSQL:** Criar projeto com branches separadas (`dev`, `preview`, `production`). Configurar `DATABASE_URL` (endpoint `-pooler`) e `DATABASE_URL_UNPOOLED` (endpoint direto) em `.env.local` (branch `dev`) e na Vercel (Preview → `preview`, Production → `production`).
2. **Vercel:** Conectar o repositório `joseliosamy/analysis-of-competitive-examinations` no painel da Vercel com branch de produção `main`, framework Next.js (`vercel.json`) e variáveis separadas por ambiente.

## 5. Limitações Externas Registradas no Marco 3

- Sem acesso autenticado/CLI às contas externas da **Vercel** e do **Neon** neste ambiente (`vercel` e `neonctl` ausentes; nenhum plugin conectado). A vinculação remota nas plataformas e o primeiro Preview Deployment remoto aguardam conexão pelo proprietário das contas.
