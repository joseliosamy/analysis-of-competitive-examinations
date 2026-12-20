# Arquitetura de Segurança e Privacidade — `SECURITY_ARCHITECTURE.md`

## 1. Modelo de Defesa em Profundidade

A segurança da plataforma nunca depende de ocultação visual no frontend. Toda verificação de autenticação, propriedade e validação ocorre obrigatoriamente no servidor (`src/server/*` marcado com `import 'server-only'`).

| Camada | Controle Arquitetural | Requisito Atendido |
| --- | --- | --- |
| **Autenticação** | Better Auth armazenando usuários e sessões no Neon PostgreSQL; hash de senha forte (scrypt/Argon2id padrão do provedor); mensagens genéricas em falha de login (anti-enumeração de e-mail). | `FR-001`, `NFR-006` |
| **Sessões e Cookies** | Cookies de sessão `HttpOnly`, `Secure` (produção), `SameSite=Lax`, rotação de sessão e invalidação imediata no logout. | `FR-002`, `NFR-006` |
| **Autorização e Multi-Tenancy** | Helper central `requireUser()` em todo Server Component, Server Action e Route Handler; todos os repositórios exigem `userId` vindo da sessão como parâmetro obrigatório em todas as cláusulas `WHERE` e validam ownership de qualquer FK recebida (`examId`, `subjectId`, `parentId`, `nodeId`) antes de mutações (anti-IDOR). | `FR-003`, `BR-023`, `NFR-006` |
| **CSRF e Origem** | Server Actions possuem validação nativa de `Origin`/`Host` no Next.js; Route Handlers mutáveis (`/api/imports/*`) exigem same-origin estrito e não expõem CORS aberto (`*`). | `NFR-006` |
| **Validação e Ingestão JSON** | Limite de upload de `2 MB` (verificado por header `Content-Length` e leitura controlada do stream), máximo `300` questões/lote, máximo `20` níveis por caminho taxonômico, `JSON.parse` seguro, Zod `.strict()` no backend, escape automático no React e proibição de `dangerouslySetInnerHTML` sem sanitização estrita. | `FR-026`, `NFR-007` |
| **Rate Limiting** | Limitação de taxa por IP/usuário em rotas sensíveis (`/api/auth/*`, `/api/imports/preview`, `/api/imports/commit`) para mitigação de força bruta e abuso serverless. | `NFR-006`, `NFR-007` |
| **Security Headers** | Configurados em `next.config.ts` / Middleware: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restritiva e `Content-Security-Policy` (CSP) explícita. | `NFR-006` |
| **Logs e Auditoria** | Logging estruturado sem vazar `raw_payload`, senhas, cookies ou `DATABASE_URL`; trilha funcional em `audit_events` para retificações de gabarito, exclusões de prova e alterações na taxonomia. | `FR-014`, `NFR-009` |
| **Credenciais e Backups** | Segredos somente em Vercel Env Vars e `.env.local` (ignorado em `.gitignore`); zero prefixo `NEXT_PUBLIC_` para segredos; backups automáticos e Point-in-Time Recovery (PITR) gerenciados pelo Neon PostgreSQL. | `NFR-009` |

---

## 2. Privacidade e Política de Indexação (SEO)

A plataforma separa estritamente área pública e área privada no roteamento do App Router (`PEN-04` resolvida):

| Grupo de Rotas | Exemplos | Política de Indexação | Metadados |
| --- | --- | --- | --- |
| **Área Pública `(public)`** | `/` (apresentação enxuta do produto), `/login`, `/register` | `/` indexável (`index, follow`); `/login` e `/register` como `noindex, follow` | `title`, `description`, OpenGraph, `sitemap.xml` contendo apenas `/` |
| **Área Privada `(app)`** | `/dashboard`, `/subjects`, `/exams`, `/imports`, `/history`, `/taxonomy`, `/settings` | **`robots: { index: false, follow: false }`** + cabeçalho HTTP **`X-Robots-Tag: noindex, nofollow`** + bloqueio em `robots.txt` | Metadados funcionais simples sem vazar dados do candidato |
| **APIs (`/api/*`)** | `/api/imports/*`, `/api/search`, `/api/auth/*` | **`X-Robots-Tag: noindex, nofollow`** + `Cache-Control: no-store` | Sem exposição pública |
