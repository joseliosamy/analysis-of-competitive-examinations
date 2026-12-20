# ADR-001: Stack Tecnológica

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
A auditoria do Marco 0 comprovou que o repositório está em estado greenfield (`0` arquivos de código e `0` dependências instaladas), com hospedagem prevista na Vercel e banco previsto no Neon PostgreSQL.

## 2. Problema
Escolher uma stack coesa, de alta produtividade, com tipagem ponta a ponta, excelente suporte a SQL relacional avançado e deploy sem atrito na Vercel.

## 3. Alternativas Avaliadas
1. **Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui + Drizzle ORM + Neon PostgreSQL + Zod + Vitest + Playwright.**
2. **Vite (React SPA) + API separada em NestJS/Fastify + Prisma.**
3. **Remix / React Router v7 + Prisma + Supabase.**

## 4. Decisão
Adotar a **Alternativa 1**: Next.js (App Router, LTS estável), TypeScript (`strict: true`), React, Tailwind CSS, shadcn/ui, Recharts, TanStack Table, Neon PostgreSQL, Drizzle ORM, Zod, Better Auth, Vitest e Playwright, hospedados na Vercel com CI no GitHub Actions.

## 5. Justificativa
- Zero custo de migração (repositório greenfield).
- Integração nativa entre Next.js e Vercel (Preview Deployments, Server Components, Server Actions).
- Drizzle ORM entrega controle SQL direto para CTEs/Closure Table e bundle mínimo em funções serverless.
- Tailwind + shadcn/ui oferecem controle total de acessibilidade WCAG 2.2 AA e customização de árvores expansíveis e tabelas analíticas.

## 6. Consequências
- Equipe trabalha em um único repositório TypeScript com compartilhamento de tipos e schemas Zod entre cliente e servidor.
- Exige atenção à fronteira entre Server Components e Client Components (`import 'server-only'`).

## 7. Riscos
- Divergência do Node local (`v26.15.1`) frente ao runtime LTS da Vercel (`22.x`). **Mitigação:** fixar `.nvmrc` e `engines.node` no Marco 3.
