# ADR-010: Arquitetura de APIs e Comunicação Interna

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O Next.js App Router oferece três mecanismos oficiais de comunicação servidor-cliente: Server Components (RSC), Server Actions e Route Handlers (`/api/*`).

## 2. Problema
Definir uma convenção clara e uniforme para que o time não crie endpoints REST redundantes nem misture padrões incoerentemente.

## 3. Alternativas Avaliadas
1. **API REST completa (`/api/*`) consumida via `fetch` / TanStack Query em todas as telas.**
2. **Padrão híbrido idiomático:** RSC para leituras de página, Server Actions para mutações de formulários/CRUD e Route Handlers apenas onde HTTP explícito agrega valor (Auth, Importação JSON com upload até 2 MB, Busca assíncrona em debounce e Healthcheck).

## 4. Decisão
Adotar a **Alternativa 2** com envelope padronizado `{ ok: true, data } | { ok: false, error: { code, message, details } }` e validação Zod obrigatória em todas as fronteiras.

## 5. Justificativa
- Reduz boilerplate e tamanho do bundle cliente (dashboards chegam prontos via RSC com `Promise.all` e `<Suspense>`).
- Mantém semântica HTTP completa (`413`, `422`, `409`, `429`) nos fluxos críticos de upload/importação JSON e busca assíncrona.
- Todas as operações delegam aos mesmos Services (`ExamService`, `ImportService`, etc.), evitando duplicação de lógica.

## 6. Consequências
- Futura exposição de API pública/mobile poderá adicionar Route Handlers finos chamando os mesmos Services sem refatorar domínio.

## 7. Riscos
- Tentação de chamar banco diretamente de Server Components pulando Services. **Mitigação:** regra obrigatória de que páginas chamam somente Services autorizados.
