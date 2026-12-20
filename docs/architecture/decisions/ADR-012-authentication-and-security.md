# ADR-012: Autenticação, Autorização e Política de Privacidade/SEO

- **Status:** Aceita (encerra `PEN-01` e `PEN-04` do Marco 1)
- **Data:** 2026-12-20

## 1. Contexto
Os dados de desempenho do concurseiro são privados e exigem controle de acesso rigoroso, isolamento multi-tenant (`user_id`) e proteção contra indexação em mecanismos de busca (`FR-001`–`FR-003`, `NFR-006`, `NFR-008`).

## 2. Problema
Definir o provedor de autenticação, o modelo de autorização e a fronteira entre páginas públicas e privadas.

## 3. Alternativas Avaliadas
1. **Better Auth com adapter Drizzle/PostgreSQL no Neon.**
2. **Auth.js (NextAuth v5) com adapter Drizzle.**
3. **Clerk (SaaS gerenciado de autenticação).**

## 4. Decisão
Adotar **Better Auth** persistindo usuários e sessões diretamente no Neon PostgreSQL via Drizzle ORM, combinado com:
- `requireUser()` obrigatório no servidor em toda operação privada.
- Área pública enxuta em `/` (indexável com SEO/OpenGraph), `/login` e `/register` (`noindex, follow`) e área privada `(app)/*` com `robots: noindex, nofollow` + `X-Robots-Tag: noindex, nofollow`.

## 5. Justificativa
- Mantém `users.id` nativamente no mesmo PostgreSQL das tabelas de domínio (FKs reais sem webhooks de sincronização externa nem lock-in de precificação por MAU).
- Excelente suporte TypeScript nativo para e-mail/senha + futura expansão OAuth (Google) e cookies `HttpOnly`, `Secure`, `SameSite=Lax`.
- Separação `(public)` vs `(app)` entrega presença pública limpa sem jamais expor dados privados ao Google.

## 6. Consequências
- Requer implementação limpa das telas de `/login` e `/register` usando componentes do próprio Design System (esforço baixo).

## 7. Riscos
- Falha em aplicar filtro `userId` em alguma query nova (IDOR). **Mitigação:** assinatura obrigatória `(userId: string, ...)` em todos os métodos de repositório e testes de integração anti-IDOR obrigatórios no CI.
