# Arquitetura de Testes e Garantia de Qualidade — `TEST_ARCHITECTURE.md`

## 1. Pirâmide de Testes Orientada ao Risco do Domínio

Em vez de perseguir metas artificiais em código trivial de UI, a estratégia concentra máxima cobertura nas áreas onde um bug compromete a confiança do candidato: **Motor de Avaliação**, **Árvore de Taxonomia / Roll-up**, **Pipeline de Importação JSON** e **Isolamento Multi-Tenant**.

| Camada | Ferramenta | Escopo Principal | Meta de Qualidade |
| --- | --- | --- | --- |
| **1. Unitários** | **Vitest** | `AssessmentEngine` (`TC-MATH-01`–`08`, pesos, políticas de anulada, denominador zero), normalização de labels, prevenção de ciclos em memória, validação Zod das 9 camadas do JSON | **≥ 90%** em `src/modules/assessment/` e `src/modules/imports/validators/` |
| **2. Integração** | **Vitest + Neon Test Branch** | Repositórios Drizzle, constraints SQL (`UNIQUE(exam_id, question_number)`, `UNIQUE NULLS NOT DISTINCT`, `ON DELETE RESTRICT`), sincronização de `topic_node_closure`, roll-up deduplicado (`COUNT(DISTINCT)`), transações ACID com rollback forçado, idempotência por `source_hash` e testes anti-IDOR entre 2 usuários | **100%** dos serviços críticos e constraints de integridade cobertos |
| **3. E2E Funcionais** | **Playwright** | Jornadas completas `UF-A` a `UF-E` (autenticação → criar prova → importar JSON com categoria desconhecida → confirmar → expandir árvore de 5 níveis → aplicar filtros → comparar provas → corrigir gabarito) | Fluxos críticos `Must Have` 100% verdes antes de release |
| **4. Visual & Responsivo** | **Playwright + `/browser` (Antigravity)** | Inspeção visual real obrigatória em **`1440px` (Desktop)**, **`768px` (Tablet)** e **`390px` (Mobile)**, verificação de console (`0` erros/hydration warnings), rede (`0` falhas 4xx/5xx) e `axe-core` (WCAG 2.2 AA) | Gate obrigatório em toda entrega que altere interface |

---

## 2. Cenários Visuais Permanentes Obrigatórios

Toda alteração em interface deverá validar visualmente nos 3 viewports (`1440px`, `768px`, `390px`):
1. **Tela de Login / Registro** (estados normal e erro de credencial).
2. **Dashboard Geral** (estado vazio inicial + estado populado com KPIs, gráfico e ranking).
3. **Painel de Matérias / Árvore Hierárquica** (expansão até o 5º nível e navegação mobile por breadcrumb).
4. **Assistente de Importação JSON** (prévia com erros bloqueantes + prévia com categorias desconhecidas prontas para resolução).
5. **Listagem e Detalhe de Prova** (com edição controlada de questão e badges de status acessíveis).
6. **Comparação de Provas** (2+ provas heterogêneas com `p.p.` e células `—`).

---

## 3. Gates de Qualidade no CI (Definição de Pronto)

Nenhum Pull Request será considerado pronto sem passar em:
1. `npm run lint` (ESLint zero erros).
2. `npm run typecheck` (`tsc --noEmit` em modo `strict`).
3. `npm run test:unit` (Vitest 100% verde, incluindo `TC-MATH-01`–`08`).
4. `npm run test:integration` (contra branch de teste Neon quando schema/serviços forem alterados).
5. `npm run build` (Next.js production build sem warnings críticos).
6. Verificação visual real no navegador (`/browser` / Playwright) para mudanças de UI.
