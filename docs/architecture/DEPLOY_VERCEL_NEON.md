# Guia de Deploy, Ambientes e Estabilização — Vercel + Neon PostgreSQL

Este documento consolida o procedimento oficial de publicação, configuração de ambientes, migrations, verificação pós-deploy e rollback do **Concurso Analytics**.

## 1. Arquitetura de Publicação

- **Fluxo:** `GitHub → GitHub Actions CI → Vercel → Neon PostgreSQL`
- **Branch de Produção:** `main`
- **Branches de Preview:** branches de feature/refactor e Pull Requests
- **Configuração Vercel ([vercel.json](../../vercel.json)):**
  - Framework Preset: `Next.js`
  - Install Command: `npm ci`
  - Build Command: `npm run build`
  - Output Directory: padrão Next.js (`.next`)
  - Node.js: `>= 22.x` (`.nvmrc`)

## 2. Inventário de Variáveis de Ambiente

Nunca versione arquivos `.env` ou `.env.local`. Configure na Vercel em **Project Settings → Environment Variables**:

| Variável | Tipo | Development | Preview | Production | Finalidade |
| --- | --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Pública | `http://localhost:3000` | URL do Preview (opcional — `VERCEL_URL` já é incluída em `trustedOrigins`) | `https://<dominio-producao>` | URL canônica da aplicação e autenticação |
| `DATABASE_URL` | Privada | Branch Neon `dev` (ou PGlite local) | Branch Neon `preview` (pooled) | Branch Neon `production` (pooled) | Conexão runtime serverless (`-pooler`) |
| `DATABASE_URL_UNPOOLED` | Privada | Branch Neon `dev` (direta) | Branch Neon `preview` (direta) | Branch Neon `production` (direta) | Execução de migrations via `drizzle-kit` |
| `BETTER_AUTH_SECRET` | Privada | Chave aleatória >= 32 chars | Chave aleatória >= 32 chars | Chave aleatória >= 32 chars (exclusiva) | Assinatura de sessões Better Auth |

> **Observação:** Em produção (`NODE_ENV=production`), o fallback local PGlite é **bloqueado automaticamente** quando `DATABASE_URL` não está configurada e `ALLOW_LOCAL_PGLITE` não é `'true'`. `BETTER_AUTH_SECRET` também exige chave >= 32 caracteres em produção.

### Como gerar `BETTER_AUTH_SECRET`
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3. Segurança e Headers

Configurado em [next.config.ts](../../next.config.ts) e [src/app/robots.ts](../../src/app/robots.ts):
- Headers globais: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- Rotas privadas (`/api/*`, `/provas`, `/desempenho`, `/notas-de-corte`, `/conta` e rotas legadas): `X-Robots-Tag: noindex, nofollow` e `Cache-Control: no-store`.
- Cookies de sessão: `HttpOnly`, `SameSite=Lax`, `Secure` em produção HTTPS.
- `trustedOrigins` do Better Auth ([src/server/auth/config.ts](../../src/server/auth/config.ts)): inclui `NEXT_PUBLIC_APP_URL`, `VERCEL_URL` e `VERCEL_PROJECT_PRODUCTION_URL` automaticamente para suportar Preview Deployments e domínio de produção.

## 4. Migrations Neon PostgreSQL (`drizzle/`)

As migrations versionadas atuais são **aditivas**:
- `0000_cultured_shotgun.sql` — Schema inicial (auth, audit, exames base)
- `0001_curly_piledriver.sql` — Taxonomia hierárquica (`subjects`, `topic_nodes`, closure table)
- `0002_groovy_odin.sql` — Importação JSON e questões
- `0003_married_husk.sql` — Motor de avaliação e snapshots
- `0004_productive_ser_duncan.sql` — Histórico e evolução
- `0005_watery_magdalene.sql` — Base histórica e simulador de notas de corte
- `0006_clever_the_twelve.sql` — Extensões aditivas (`external_key`, `contest_scoring_rules`, `historical_staging_records`)

### Procedimento seguro para aplicar migrations
1. Testar primeiro na branch Neon `preview` / `dev`:
   ```bash
   DATABASE_URL_UNPOOLED="<url-direta-neon>" npm run db:migrate
   ```
2. Verificar `/api/health` após deploy de Preview (`status: "ok"`, `database.driver: "neon"`, `database.status: "connected"`).
3. Somente após validar Preview, aplicar na branch Neon `production` (com backup/snapshot automático do Neon habilitado).
4. **Nunca** executar seeds fictícios em produção.

## 5. Verificação Pós-Publicação

1. Confirmar HTTPS ativo na URL publicada.
2. Acessar `GET /api/health` e validar:
   - HTTP `200`
   - `checks.database.driver === "neon"`
   - `checks.database.status === "connected"`
   - `checks.auth.configured === true`
3. Testar com conta isolada: cadastro/login → `Minhas Provas` → `Adicionar Prova` → `Resultado da Prova` (edição inline com recálculo automático) → `Desempenho` → `Notas de Corte` → alternância Light/Dark.
4. Verificar ausência de erros `5xx` nos logs da Vercel (**Deployments → Functions → Logs**).

## 6. Procedimento de Rollback

1. **Aplicação (Vercel Instant Rollback):**
   - Acessar **Vercel → Project → Deployments**.
   - Localizar o último deployment estável anterior em **Production**.
   - Abrir o menu `⋮` → **Promote to Production** (ou **Instant Rollback**).
2. **Banco de Dados (Neon):**
   - Como as migrations `0000`–`0006` são aditivas, o rollback da aplicação normalmente é seguro sem reverter o schema.
   - Em caso de incidente de dados, utilizar **Neon → Restore / Point-in-time Recovery** na branch afetada.
