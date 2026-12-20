# ADR-007: Arquitetura do Motor de Avaliação (Assessment Engine)

- **Status:** Aceita
- **Data:** 2026-12-20

## 1. Contexto
O motor de avaliação é o núcleo de confiabilidade do produto (`BR-001`–`BR-009`). Erros de arredondamento, interpretação incorreta de questões anuladas ou confiança em cálculos vindos da IA externa destruiriam a credibilidade da plataforma.

## 2. Problema
Definir onde e como os estados das questões e os 11 indicadores matemáticos serão calculados, garantindo consistência após retificações e ausência de ambiguidade terminológica.

## 3. Alternativas Avaliadas
1. **Armazenar resultados e notas pré-calculados em colunas do banco atualizadas por triggers ou pela importação.**
2. **Módulo TypeScript puro (`src/modules/assessment/engine.ts`) determinístico, sem estado e sem dependências externas, calculando resultados a partir dos dados brutos do banco e aplicando regras configuráveis por prova.**

## 4. Decisão
Adotar a **Alternativa 2**: Motor de Avaliação puro no backend usando o enum canônico **`CORRECT`**, **`INCORRECT`** (`WRONG` no PRD), **`BLANK`**, **`VOID`** (`ANNULLED` no PRD) e **`PENDING`**, com política padrão `EXCLUDE_FROM_TOTAL` e suporte a `AWARD_ALL` e `CUSTOM_POINTS`.

## 5. Justificativa
- Elimina risco de métricas obsoletas/dessincronizadas após edição de gabarito, anulação ou mudança de regra de pontuação (`BR-020`).
- Permite testar exaustivamente `TC-MATH-01` a `TC-MATH-08` em milissegundos no Vitest sem precisar de banco de dados.
- Garante `BR-003` (IA externa nunca define resultado oficial) e `BR-008` (denominador zero sempre retorna `null`, nunca `NaN` ou `0%`).

## 6. Consequências
- Reprocessamento pós-correção é imediato e automático via invalidação de cache de leitura (`revalidateTag`).
- Necessidade de manter a mesma lógica de classificação refletida nas consultas agregadas do `AnalyticsService`.

## 7. Riscos
- Divergência sutil entre classificação em SQL (para agregação rápida) e classificação em TypeScript. **Mitigação:** testes de integração comparando a saída agregada do `AnalyticsService` com o cálculo direto do `AssessmentEngine` sobre o mesmo conjunto de questões.
