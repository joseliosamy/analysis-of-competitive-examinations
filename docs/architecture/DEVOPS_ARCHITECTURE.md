# Arquitetura de DevOps, Ambientes e Deploy — `DEVOPS_ARCHITECTURE.md`

## 1. Fluxo Integrado: GitHub → Vercel → Aplicação → Neon PostgreSQL

```mermaid
flowchart LR
    DEV["Ambiente Local\n(Windows/Linux + Node 22 LTS\n+ Branch Neon Dev)"] -->|"Push de feature branch"| GH["GitHub Repository\n(Pull Request + GitHub Actions CI)"]
    GH -->|"Lint + Typecheck + Vitest + Build"| CI{"CI Verde?"}
    CI -- "Nao" --> BLOCK["Merge Bloqueado"]
    CI -- "Sim" --> PREV["Vercel Preview Deploy\n(URL isolada por PR)"]
    PREV <-->|"Conexao Pooled"| NEON_PREV[("Neon Preview Branch\n(Isolado de Producao)")]
    GH -->|"Merge aprovado em main"| PROD["Vercel Production Deploy"]
    PROD <-->|"DATABASE_URL (Pooled TLS)"| NEON_PROD[("Neon Production Branch\n(PITR + Backups)")]
    GH -.->|"Migrations via DATABASE_URL_UNPOOLED"| NEON_PROD
```

---

## 2. Estratégia Git e Governança de Branches

- **`main`:** Branch protegida, sempre deployável em produção. Proibido push direto e proibido `force push`.
- **Branches de trabalho:** Nomenclatura padronizada por escopo: `docs/*`, `feat/*`, `fix/*`, `chore/*`.
- **Commits:** Padrão Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`) garantindo histórico rastreável.
- **Pull Requests:** Todo PR dispara GitHub Actions CI (`npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`) e gera um **Preview Deployment** automático na Vercel.
- **Alinhamento do ambiente Windows (achado Marco 0):** Fixar `.nvmrc` (`22`) + `engines.node` (`>=22 <23` LTS) no `package.json`, adicionar `.gitattributes` com `* text=auto eol=lf` e orientar uso de `npm.cmd` ou `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` no PowerShell 5.1, além de configurar `git config --global user.name` e `user.email`.

---

## 3. Separação de Ambientes e Variáveis de Ambiente

> **Regra de segurança:** Nenhum valor real de variável é armazenado em código ou documentação. Apenas `.env.example` (com chaves vazias) é versionado.

| Variável | Escopo | Uso | Obrigatória |
| --- | --- | --- | --- |
| `DATABASE_URL` | Server-only | Connection string **pooled** do Neon (`-pooler` + `?sslmode=require`) para runtime serverless | Sim |
| `DATABASE_URL_UNPOOLED` | CI / CLI Migrations | Connection string **direta** do Neon usada exclusivamente pelo `drizzle-kit migrate` | Sim |
| `BETTER_AUTH_SECRET` (ou `AUTH_SECRET`) | Server-only | Chave criptográfica aleatória (≥ 32 bytes) para assinatura de cookies/sessões | Sim |
| `NEXT_PUBLIC_APP_URL` | Público | URL canônica da aplicação (ex.: `http://localhost:3000` local, URL de produção na Vercel) para links de auth e metadados públicos | Sim |
| `NODE_ENV` | Runtime | Gerenciado automaticamente (`development` / `production`) | Automática |

### Isolamento por Ambiente
1. **Local:** `.env.local` (ignorado em `.gitignore`) apontando para uma **branch Neon `dev`** dedicada — nunca apontar desenvolvimento local para a branch `production`.
2. **Preview (PRs):** Variáveis de Preview na Vercel integradas ao **Neon Branching** (cada PR usa branch efêmera derivada do schema mais recente, sem tocar dados reais).
3. **Produção:** Variáveis de Production na Vercel apontando exclusivamente para a branch `main` (produção) do Neon.

---

## 4. Estratégia de Banco de Produção e Migrations

- **Migrations controladas:** Geradas via `drizzle-kit generate` (SQL explícito revisado em PR) e aplicadas via `drizzle-kit migrate` usando `DATABASE_URL_UNPOOLED`.
- **Compatibilidade (Expand-and-Contract):** Toda evolução futura de schema deve ser aditiva primeiro (adicionar coluna nullable/nova tabela → atualizar código → backfill → remover coluna antiga em release posterior), evitando downtime durante rollout na Vercel.
- **Backup e Recuperação:** Apoiados pelo **Point-in-Time Recovery (PITR)** e snapshots gerenciados do Neon PostgreSQL, permitindo restauração para um timestamp exato em caso de incidente operacional.
- **Observabilidade:** Logs estruturados de erro capturados na Vercel (sem dados sensíveis), monitoramento de latência e conexões no painel do Neon e endpoint `GET /api/health` verificando conectividade básica com o banco.
