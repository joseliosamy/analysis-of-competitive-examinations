# Implementação do Dashboard e Experiência do Usuário (Marco 8)

**Data:** 2026-12-20  
**Branch de entrega:** `feat/dashboard`  
**Referências:** `docs/product/PRD.md`, `docs/product/BUSINESS_RULES.md` (`BR-007`–`BR-009`, `BR-015`–`BR-016`, `BR-022`–`BR-023`), `docs/architecture/ANALYTICS_ARCHITECTURE.md`, `docs/architecture/ASSESSMENT_IMPLEMENTATION.md`, `docs/ux/SCREEN_SPECIFICATIONS.md`.

---

## 1. Princípio Fundamental: Fonte Única de Verdade

O Dashboard **não** duplica fórmulas nem recalcula regras de avaliação no frontend. Toda consolidação executa no backend em [`AnalyticsService`](../../src/modules/analytics/service.ts) reutilizando diretamente:
- `evaluateExamQuestions` e `summarizeEvaluatedQuestions` ([`src/modules/assessment/engine.ts`](../../src/modules/assessment/engine.ts)) — núcleo matemático exato em `BigInt` do Marco 7.
- `buildTaxonomyPerformanceRollup` ([`src/modules/assessment/rollup.ts`](../../src/modules/assessment/rollup.ts)) — roll-up hierárquico bottom-up deduplicado por `Set<questionId>` (`BR-015`) com isolamento explícito de questões não classificadas (`BR-016`).
- `TaxonomyService.getTaxonomyTree` ([`src/modules/taxonomy/service.ts`](../../src/modules/taxonomy/service.ts)) — árvore taxonômica real de profundidade variável (Marco 5).

---

## 2. Indicadores Oficiais e Comparabilidade de Pontuação (`BR-007`–`BR-009`)

| Indicador | Fórmula / Origem | Denominador Zero (`BR-008`) |
| --- | --- | --- |
| **Aproveitamento Geral** | $N_c / N_v \times 100$ (onde $N_v = N_c + N_w + N_b$) | `null` → `—` |
| **Precisão nas Respondidas** | $N_c / (N_c + N_w) \times 100$ | `null` → `—` |
| **Taxa de Resposta** | $(N_c + N_w) / N_v \times 100$ | `null` → `—` |
| **Distribuição das Questões** | $N_c + N_w + N_b + N_a + N_p = N_{\text{total}}$ | Exibe estado vazio |
| **Pontuação Consolidada** | Somente exibida quando todas as provas filtradas compartilham a mesma assinatura de regra (`pointsPerCorrect`, `pointsPerWrong`, `pointsPerBlank`, `voidPolicy`, `allowNegativeScore`). | Em regras heterogêneas exibe `"Escalas distintas"` + explicação `BR-009` e lista cada prova separadamente |

---

## 3. Filtros Reais e Contrato de API

- **Endpoint protegido:** `GET /api/analytics/dashboard` ([`route.ts`](../../src/app/api/analytics/dashboard/route.ts))
  - Exige sessão válida (`requireApiUser`) e escopo estrito por `userId` (anti-IDOR).
  - Retorna `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`.
  - Parâmetros validados via Zod ([`schemas.ts`](../../src/modules/analytics/schemas.ts)): `examId` (UUID), `contest`, `board`, `subjectId` (UUID), `statusScope` (`ALL | EVALUATED | IN_PROGRESS`).
- **Carregamento inicial SSR:** [`src/app/(app)/dashboard/page.tsx`](../../src/app/(app)/dashboard/page.tsx) lê `searchParams` no servidor e hidrata o `DashboardWorkspace` sem waterfall inicial; alterações de filtro sincronizam a URL e consultam `/api/analytics/dashboard`.
- **Performance:** utiliza no máximo 5 consultas em lote indexadas por `user_id` e `exam_id` (zero consultas N+1).

---

## 4. Componentes Visuais e Acessibilidade (WCAG 2.2 AA)

Implementados em [`src/components/dashboard/`](../../src/components/dashboard/):
- **[`dashboard-workspace.tsx`](../../src/components/dashboard/dashboard-workspace.tsx):** cabeçalho, barra de filtros reais, cards de KPIs, banner condicional de pendências/não classificadas, lista contextualizada de provas no recorte, estados de carregamento (skeletons), erro com recuperação (`Tentar novamente`), onboarding vazio e vazio filtrado (`Limpar filtros`).
- **[`distribution-donut-chart.tsx`](../../src/components/dashboard/distribution-donut-chart.tsx):** gráfico de rosca em SVG semântico usando Design Tokens, legenda acessível (cor + ícone + rótulo textual + percentual) e alternância para **tabela acessível** (`Ver tabela`).
- **[`subject-accuracy-chart.tsx`](../../src/components/dashboard/subject-accuracy-chart.tsx):** barras horizontais comparativas por matéria com ordenação real (`Menor aproveitamento`, `Maior aproveitamento`, `Mais questões`, `Ordem alfabética`) e clique para filtrar a matéria.
- **[`dashboard-taxonomy-explorer.tsx`](../../src/components/dashboard/dashboard-taxonomy-explorer.tsx):** painéis expansíveis por matéria e navegação recursiva de profundidade variável (5, 8, 20 níveis), diferenciando consolidado da subárvore vs. questões diretas, sinalizando `Amostra pequena` (`< 3` questões válidas) e isolando **Questões Sem Classificação Taxonômica** com links diretos para cada prova.

---

## 5. Testes e Evidências Visuais

- **Unitários ([`tests/unit/analytics-helpers.test.ts`](../../tests/unit/analytics-helpers.test.ts)):** validação Zod de parâmetros da URL e ordenação de matérias preservando `null` ao final.
- **Integração e Segurança ([`tests/integration/analytics.test.ts`](../../tests/integration/analytics.test.ts)):** estado vazio, consolidação de 2 provas heterogêneas (Cebraspe `+1/-1` + FCC `+1/0`), verificação de `BR-009` (`isComparable: false` vs `true` ao filtrar banca), filtros combinados, roll-up de 5 níveis sem dupla contagem, isolamento de não classificadas e isolamento anti-IDOR Usuário A vs B.
- **E2E ([`tests/e2e/dashboard.spec.ts`](../../tests/e2e/dashboard.spec.ts)):** bloqueio anônimo (`401`), estado de onboarding, dashboard populado com 2 provas heterogêneas, alternância gráfico ↔ tabela, filtro por banca, expansão até nível 4, filtro vazio e `Limpar filtros` em `1440px`, `768px` e `390px`.
- **Evidências visuais (Playwright Chromium — zero overflow, zero erros de console/rede):**
  - Estado vazio Desktop `1440×900`: [`dashboard-empty-desktop-1440.png`](../audit/evidence/marco-8/dashboard-empty-desktop-1440.png)
  - Dashboard Desktop `1440×900`: [`dashboard-desktop-1440.png`](../audit/evidence/marco-8/dashboard-desktop-1440.png)
  - Dashboard Tablet `768×1024`: [`dashboard-tablet-768.png`](../audit/evidence/marco-8/dashboard-tablet-768.png)
  - Dashboard Mobile `390×844`: [`dashboard-mobile-390.png`](../audit/evidence/marco-8/dashboard-mobile-390.png)

---

## 6. Fronteira de Escopo

Conforme o Plano Mestre v3.0, **não** foram antecipados neste marco:
- Histórico longitudinal, gráficos de evolução temporal por período, comparador lado a lado entre 2–4 provas (`/history/compare`) e detecção temporal de dificuldades recorrentes (**Marco 9**).
