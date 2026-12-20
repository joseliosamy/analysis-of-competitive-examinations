# ADR-015: PostgreSQL Embarcado (PGlite) para Testes e Desenvolvimento Local Sem Neon

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
No Marco 4, a camada de persistência (15 tabelas Drizzle + migrations SQL versionadas) e o Better Auth precisam ser validados integralmente contra um PostgreSQL 16 real (constraints `UNIQUE NULLS NOT DISTINCT`, `ON DELETE RESTRICT`, `CHECK`, transações ACID e testes anti-IDOR entre dois usuários), mesmo quando o desenvolvedor ou o ambiente CI ainda não dispõe de credenciais remotas do Neon PostgreSQL em `.env.local`.

## 2. Problema
Como garantir testes reais de banco, migrations SQL e E2E de autenticação sem usar mocks artificiais e sem comprometer o uso obrigatório do Neon PostgreSQL em produção/preview.

## 3. Alternativas Avaliadas
1. **Mockar consultas Drizzle em memória nos testes unitários.**
2. **Exigir Docker / PostgreSQL instalado manualmente em todo host local.**
3. **Manter `@neondatabase/serverless` como driver oficial quando `DATABASE_URL` está configurada (obrigatório em produção) e habilitar `@electric-sql/pglite` (PostgreSQL 16 real via WASM) exclusivamente como fallback em testes (`createIsolatedTestDatabase`) e desenvolvimento local sem `DATABASE_URL`.**

## 4. Decisão
Adotar a **Alternativa 3** (`src/server/db/index.ts`), garantindo que `migrate()` execute literalmente os mesmos arquivos SQL versionados de `drizzle/` no PGlite e que em `NODE_ENV=production` sem `DATABASE_URL` (e sem flag explícita local `ALLOW_LOCAL_PGLITE=true`) a aplicação lance erro explícito exigindo o Neon.

## 5. Justificativa
- Valida SQL real do PostgreSQL 16 (constraints, FKs, índices parciais, rollbacks ACID e Better Auth) sem mocks mentirosos e sem dependência de Docker no Windows.
- Permite que `npm run test` rode de forma 100% reproduzível no GitHub Actions CI sem expor credenciais de banco.
- Zero impacto na arquitetura de produção com Neon PostgreSQL.

## 6. Consequências
- `@electric-sql/pglite` permanece em `devDependencies`, externalizado no `serverExternalPackages` do Next.js e carregado via dynamic `import()` apenas quando necessário.
- A pasta `.data/` usada em desenvolvimento local é ignorada pelo `.gitignore`.

## 7. Riscos
- Extensões específicas de produção (como `pg_trgm` no Marco 6+) precisarão ser testadas também contra uma branch real de desenvolvimento do Neon assim que as credenciais forem conectadas.
