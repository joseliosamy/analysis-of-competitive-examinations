# ADR-013: Estratégia de Testes e Inspeção Visual

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O produto depende de exatidão matemática (Assessment Engine), integridade transacional/hierárquica (PostgreSQL) e usabilidade responsiva em 3 larguras (`1440px`, `768px`, `390px`).

## 2. Problema
Estruturar uma pirâmide de testes sustentável que previna bugs críticos sem criar suítes frágeis ou lentas.

## 3. Alternativas Avaliadas
1. **Apenas testes manuais + smoke tests básicos.**
2. **Pirâmide em 4 níveis: Vitest (unitário de domínio) + Vitest contra Neon Test Branch (integração SQL/ACID/IDOR) + Playwright (E2E funcional + `axe-core`) + Inspeção visual obrigatória no navegador (`/browser` e Playwright nas 3 resoluções).**

## 4. Decisão
Adotar a **Alternativa 2** (`TEST_ARCHITECTURE.md`), priorizando cobertura ≥ 90% no domínio crítico (`assessment`, `imports/validators`, `taxonomy`) em vez de métricas artificiais em wrappers visuais triviais.

## 5. Justificativa
- Captura regressões matemáticas em milissegundos no CI usando `TC-MATH-01`–`08`.
- Valida constraints reais do PostgreSQL (como `UNIQUE NULLS NOT DISTINCT`, `ON DELETE RESTRICT` e `topic_node_closure`) que mocks em memória nunca detectariam.
- Garante qualidade visual real nas 3 resoluções exigidas.

## 6. Consequências
- Exige branch de banco dedicada no Neon para testes de integração no CI (limpa/resetada a cada execução).

## 7. Riscos
- Flakiness em testes E2E se dependerem de timeouts fixos. **Mitigação:** usar exclusivamente locators semânticos (`getByRole`, `getByLabel`) e esperas determinísticas do Playwright.
