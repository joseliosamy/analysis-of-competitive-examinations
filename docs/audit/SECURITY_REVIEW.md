# Auditoria de Segurança — `SECURITY_REVIEW.md`

## 1. Estado Atual de Segurança

Como o repositório está completamente vazio (`0` arquivos), não existem credenciais vazadas no histórico Git nem vulnerabilidades em dependências instaladas hoje. Contudo, a ausência total de controles fundacionais cria riscos imediatos assim que o desenvolvimento do Marco 1 começar.

| Controle de Segurança | Estado Atual | Classificação |
| --- | --- | --- |
| Arquivo `.gitignore` protegendo `.env*` | **Ausente** | Risco P1 imediato antes do primeiro commit de código |
| Arquivo `.env.example` documentando variáveis sem valores | **Ausente** | Lacuna de configuração segura |
| Autenticação (login, sessões, hash de senha/OAuth) | **Inexistente** | Lacuna P0 para MVP multiusuário |
| Autorização e isolamento por usuário (`user_id` / IDOR) | **Inexistente** | Lacuna P0 para MVP multiusuário |
| Validação de entrada e limites de payload JSON | **Inexistente** | Lacuna P0 para fluxo de importação |
| Proteção contra XSS em conteúdos vindos de JSON externo | **Inexistente** | Risco P1 no domínio |
| Security Headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy) | **Inexistente** | Lacuna P2 |
| Política de privacidade / `noindex` em rotas autenticadas | **Inexistente** | Lacuna P2 |
| Varredura de dependências (`npm audit` / Dependabot) | **Inexistente** | Lacuna P2 |

> **Verificação de segredos:** Nenhum arquivo `.env`, token, chave de API ou senha foi encontrado no repositório. Nenhum segredo foi exposto nos logs ou evidências desta auditoria.

---

## 2. Modelo de Ameaças Específico do Produto

Diferente de um CRUD genérico, esta plataforma possui vetores de risco muito específicos ligados à **ingestão de JSON gerado externamente** e ao **armazenamento de dados privados de desempenho**:

### 2.1. Ingestão de JSON Não Confiável (DoS, Prototype Pollution, Schema Abuse)
- **Cenário:** O usuário cola ou faz upload de arquivos `.json` produzidos por ferramentas externas (ou compartilhados por terceiros). Um payload malformado ou malicioso pode ter dezenas de megabytes, profundidade de aninhamento excessiva, milhares de questões falsas ou chaves especiais (`__proto__`, `constructor`).
- **Controles obrigatórios:**
  1. **Limite rígido de tamanho** no upload/endpoint (ex.: máximo `2 MB` por arquivo JSON e limite de `300` questões por lote de prova no MVP).
  2. **Limite de profundidade de caminho taxonômico** (ex.: embora a hierarquia seja dinâmica sem limite artificial de 3 níveis, impor um teto de segurança anti-abuso como `20` níveis por caminho e `120` caracteres por segmento).
  3. **Validação estrita no backend com Zod (`.strict()` ou stripping explícito)** — nunca confiar na validação apenas do cliente.
  4. **Rate limiting** no endpoint de prévia e confirmação de importação para impedir abuso de recursos serverless/Neon.

### 2.2. Cross-Site Scripting (XSS) em Enunciados, Alternativas e Comentários
- **Cenário:** Enunciados e comentários de questões importados via JSON podem conter trechos de HTML, scripts ou links maliciosos (especialmente se usuários importarem JSONs compartilhados por grupos de estudo).
- **Controles obrigatórios:**
  1. Renderizar textos como **texto plano** no React por padrão (escape automático).
  2. Se houver suporte futuro a Markdown/LaTeX em comentários, **nunca** usar `dangerouslySetInnerHTML` sem sanitização rigorosa (ex.: `rehype-sanitize` / DOMPurify) e bloquear protocolos `javascript:` em links.

### 2.3. Quebra de Controle de Acesso (IDOR / Multi-Tenancy)
- **Cenário:** Um usuário autenticado tenta acessar, editar ou excluir `/exams/[id]`, `/api/exams/[id]` ou associar questões a `taxonomy_node_id` pertencente a outro usuário.
- **Controles obrigatórios:**
  1. **Defesa em profundidade:** Toda query de leitura e escrita na camada de repositórios deve exigir `userId` vindo exclusivamente da sessão autenticada no servidor (nunca do body ou query string) e incluir `AND user_id = $userId` na cláusula `WHERE`.
  2. Validar ownership de todas as FKs recebidas (ex.: ao mover um `taxonomy_node`, confirmar que tanto o nó quanto o novo `parent_id` e `subject_id` pertencem ao mesmo `userId`).
  3. Considerar PostgreSQL **Row-Level Security (RLS)** como camada adicional quando evoluir para planos colaborativos/compartilhados.

### 2.4. Gestão de Segredos e Ambientes (Vercel + Neon)
- **Controles obrigatórios desde o primeiro commit de código:**
  1. `.gitignore` cobrindo `.env`, `.env.local`, `.env.*.local`, `*.pem`, `.vercel`.
  2. `.env.example` versionado apenas com chaves vazias e comentários (`DATABASE_URL=`, `DIRECT_URL=`, `AUTH_SECRET=`).
  3. Nunca prefixar segredos de banco ou autenticação com `NEXT_PUBLIC_`.
  4. Usar `import 'server-only'` em todos os módulos de `src/server/*` para impedir bundling acidental de credenciais no cliente.
  5. Configurar variáveis separadas por ambiente na Vercel (*Development*, *Preview* apontando para branch Neon de preview, *Production* apontando para branch Neon principal).

### 2.5. Sessões, Cookies, CORS e Headers HTTP
- Cookies de sessão devem ser `HttpOnly`, `Secure` (em produção), `SameSite=Lax`.
- Proteção CSRF ativa em rotas de mutação (Server Actions do Next.js já validam `Origin`/`Host`, e Route Handlers devem manter política same-origin estrita sem `Access-Control-Allow-Origin: *`).
- Configurar em `next.config.ts` headers mínimos de segurança:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY` (ou `frame-ancestors 'none'` na CSP)
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` restritiva (câmera, microfone, geolocalização desabilitados)
  - `Content-Security-Policy` bem definida.
