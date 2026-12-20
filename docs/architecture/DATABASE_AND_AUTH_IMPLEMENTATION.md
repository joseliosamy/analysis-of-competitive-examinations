# Implementação de Banco de Dados, Autenticação e Segurança — Marco 4 (`DATABASE_AND_AUTH_IMPLEMENTATION.md`)

Este documento consolida a implementação real entregue no **Marco 4**, alinhada ao [DATA_MODEL.md](./DATA_MODEL.md), [ER_DIAGRAM.md](./ER_DIAGRAM.md), [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md) e [ADR-012](./decisions/ADR-012-authentication-and-security.md).

## 1. Camada de Persistência (Drizzle ORM + Neon PostgreSQL)

### 1.1. Schemas Implementados (`src/server/db/schema/`)
- `auth.ts`: `users` (com `account_status` `ACTIVE`/`SUSPENDED`), `sessions`, `accounts`, `verifications`.
- `taxonomy.ts`: `subjects`, `topic_nodes` (`parent_id ON DELETE RESTRICT`, `CHECK (id <> parent_id)`, `UNIQUE NULLS NOT DISTINCT`), `topic_node_closure` (preparado para o Marco 5).
- `exams.ts`: `scoring_presets`, `exams` (regras de pontuação em `NUMERIC(8,4)` + `version`), `exam_subject_weights`.
- `imports.ts`: `import_batches` (preparado para o Marco 6).
- `questions.ts`: `exam_questions` (`UNIQUE(exam_id, question_number)`, `CHECK` rigoroso `answer_state` vs `selected_answer`, `options_json`), `question_classifications` (`UNIQUE INDEX WHERE is_primary = true`, `ON DELETE RESTRICT`), `import_items`.
- `audit.ts`: `audit_events` (rastreabilidade histórica de alterações).

### 1.2. Migrations Versionadas
- Migration inicial gerada via `npm run db:generate`: [`drizzle/0000_cultured_shotgun.sql`](../../drizzle/0000_cultured_shotgun.sql) (15 tabelas, 24 foreign keys, 18 índices e todas as constraints de integridade).
- Reconstrução integral a partir das migrations validada automaticamente em banco PostgreSQL 16 limpo nos testes de integração (`tests/integration/database-integrity.test.ts`).

### 1.3. Estratégia de Conexão (`src/server/db/index.ts`)
- **Produção / Preview / Neon (`DATABASE_URL` configurada):** `@neondatabase/serverless` (`Pool` pooled TLS) + `drizzle-orm/neon-serverless`, mantendo `DATABASE_URL_UNPOOLED` exclusiva para `drizzle-kit migrate`.
- **Desenvolvimento local / Testes sem Neon (`DATABASE_URL` ausente, apenas fora de produção ou sob `ALLOW_LOCAL_PGLITE=true`):** PostgreSQL 16 real embarcado via `@electric-sql/pglite` + `drizzle-orm/pglite` aplicando automaticamente as migrations SQL de `drizzle/` ([ADR-015](./decisions/ADR-015-embedded-pglite-dev-test-fallback.md)). Em produção sem `DATABASE_URL`, a aplicação falha explicitamente para impedir qualquer execução sem Neon.

## 2. Autenticação, Sessões e Recuperação de Acesso

- **Tecnologia:** **Better Auth** (`src/server/auth/config.ts`) integrado ao Drizzle ORM com IDs `UUID`, `emailAndPassword` (`minPasswordLength: 8`, `maxPasswordLength: 128`) e hash criptográfico **scrypt** nativo (nenhuma senha armazenada em texto puro).
- **Cookies e Sessões:** `HttpOnly`, `SameSite=Lax`, `Secure` automático em HTTPS de produção, expiração de 7 dias com renovação a cada 24h de uso e revogação real no banco no logout (`/api/auth/sign-out`).
- **Rotas de Autenticação:** `/login`, `/register`, `/forgot-password` e Route Handler `/api/auth/[...all]` com rate limiting por IP (tanto no handler quanto nas regras internas do Better Auth: `20 req/min` em `/sign-in/email` e `/sign-up/email`) e headers `X-Robots-Tag: noindex, nofollow` + `Cache-Control: no-store`.
- **Recuperação de Senha:** Estrutura de geração segura de token com expiração em `verifications` e resposta anti-enumeração implementada; o envio real de e-mail transacional depende de provedor externo (SMTP/Resend), documentado de forma transparente na UI e nos logs sem jamais simular entrega ou vazar tokens.

## 3. Autorização, Propriedade e Isolamento Multi-Tenant

- **Estratégia escolhida (Aplicação Centralizada vs RLS):** Conforme análise da Seção 9 do plano, optou-se por **autorização centralizada e obrigatória na camada de servidor/repositórios** (em vez de RLS parcial que não combina com pooling compartilhado sem contexto `SET LOCAL` em cada query).
- **Mecanismos implementados:**
  1. `requireUser()` (`src/server/auth/session.ts`) obrigatório em `src/app/(app)/layout.tsx` e páginas privadas (`/dashboard`, `/settings`), redirecionando anônimos para `/login?callbackUrl=...` e bloqueando contas `SUSPENDED`.
  2. `requireApiUser()` obrigatório em APIs privadas (`/api/me`), retornando `401 UNAUTHORIZED` com `noindex, nofollow`.
  3. Todos os repositórios (`ExamRepository`, `AuthAccountService`, `AuditRepository`) exigem `userId` vindo exclusivamente da sessão no servidor, validam formato UUID (`assertValidUuid`) e filtram toda leitura/atualização/exclusão por `AND user_id = :userId` (`assertOwnedResource`).
- **Comprovação automatizada:** `tests/integration/auth-and-isolation.test.ts` executa cenário real com **Usuário A e Usuário B**, comprovando bloqueio de leitura, edição, exclusão de provas, consulta de auditoria e revogação de sessão por manipulação de IDs.

## 4. Conformidade LGPD (Dados Pessoais Armazenados)

| Dado Pessoal | Tabela | Finalidade | Retenção / Controle |
| --- | --- | --- | --- |
| Nome de exibição (`name`) | `users` | Personalização da interface privada | Editável pelo usuário em `/settings` (com auditoria) |
| E-mail (`email`) | `users` | Identificador único de autenticação | Protegido por acesso autenticado; nunca exposto publicamente |
| Hash de senha (`password`) | `accounts` | Autenticação segura (scrypt irreversível) | Nunca retornado em APIs ou logs |
| IP / User-Agent (`ip_address`, `user_agent`) | `sessions` | Segurança e auditoria de sessões ativas | Removidos no logout/expiração; visíveis apenas ao titular |

## 5. Evidências Visuais (Marco 4)

Inspeção executada em `http://localhost:3000` via Playwright Chromium nas 3 resoluções obrigatórias (`1440px`, `768px`, `390px`) cobrindo `/login`, `/register`, `/dashboard` e `/settings`:
- Pasta de evidências: `docs/audit/evidence/marco-4/` (12 capturas sanitizadas com conta sintética de demonstração, `0` overflow horizontal, `0` erros de console e `0` falhas de rede).
