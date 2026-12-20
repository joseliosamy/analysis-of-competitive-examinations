# Implementação do Simulador de Nota de Corte e Base Histórica — `CUTOFF_SIMULATOR_IMPLEMENTATION.md`

Este documento registra a arquitetura, modelagem relacional, contrato JSON versionado, regras de privacidade (LGPD) e limites conceituais do **Marco 9.1**.

---

## 1. Separação de Domínios e Arquitetura

O módulo `src/modules/cutoff-simulator/` é independente de `assessment`, `exams` e `history`, conectando-se apenas por leitura opcional ao resumo oficial de uma avaliação do usuário (`AssessmentService.getExamAssessmentDetail`).

- **Schema e Migration Aditiva (`drizzle/0005_watery_magdalene.sql`):**
  - `historical_import_batches`, `historical_contests`, `contest_sources`, `contest_roles`, `contest_localities`, `contest_modalities`, `contest_vacancies`, `contest_cutoff_observations`, `contest_summons_events` e `contest_score_distributions`.
  - Isolamento multi-tenant (`user_id`) e integridade referencial por chaves estrangeiras e `CHECK` constraints.
- **Contrato JSON (`historical_contest_data_schema_version: "1.0"`):**
  - Implementado em [contract.ts](file:///c:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations/src/modules/cutoff-simulator/contract.ts) com Zod `.strict()`, limite de `2 MB`, validação referencial interna por `key`, bloqueio contra fonte secundária marcada como `OFFICIAL_VERIFIED` e **rejeição explícita de PII** (`cpf`, `rg`, `candidate_name`, `inscricao`, `email`, `phone`, `birth_date`).
- **Prompt Mestre v1.0.0:**
  - Disponível em [master-prompt.ts](file:///c:/Users/SnyX/Documents/dev/analysis-of-competitive-examinations/src/modules/cutoff-simulator/master-prompt.ts) e copiável diretamente na interface (`/simulator` → aba **Base Histórica**).

---

## 2. Os 6 Conceitos Diferenciados e os 3 Níveis de Análise

- **Tipos distintos de observação:** `MINIMUM_PASSING_SCORE`, `IMMEDIATE_VACANCIES_CUTOFF`, `RESERVE_LIST_CUTOFF`, `LAST_RANKED`, `LAST_SUMMONED`, `LAST_APPOINTED`, `LAST_SWORN_IN`, `STAGE_REFERENCE`, `RANKED_COUNT`.
- **Nível 1 — Comparação com Notas Históricas:** Classifica em `EXACT`, `PARTIAL` ou `INSUFFICIENT_DATA` sem percentuais arbitrários de confiança, mantendo a escala original (`score_scope` e `max_score`). Compara edições/anos e localidades (separando cidade de aplicação da prova da localidade de lotação).
- **Nível 2 — Estimativa de Classificação:** Calculada exclusivamente quando há distribuição anonimizada real (`>= 3` pontos em `contest_score_distributions`). Sempre apresentada como faixa e acompanhada de ressalva de que não constitui classificação oficial nem aplica critérios de desempate.
- **Nível 3 — Cenários Históricos de Convocação:** Linha do tempo separando convocação (`SUMMONS`), nomeação (`APPOINTMENT`), posse (`SWEARING_IN`), desistência, eliminação, ampliação de vagas e prorrogação. Não emite probabilidades fictícias nem promessas de convocação futura.

---

## 3. Versionamento de Retificações e LGPD

- Observações retificadas com `supersedes_previous: true` preservam integralmente o registro anterior marcando-o como `is_current = false`, `verification_status = 'SUPERSEDED'` e `superseded_by_id`.
- A modalidade de concorrência selecionada na simulação é processada apenas em memória e **não é persistida** no perfil do usuário.
- Nenhuma base fictícia é inserida automaticamente; a base cresce sob demanda via importação assistida por IA externa com prévia e confirmação transacional ACID.

---

## 4. Endpoints Autenticados

- `GET /api/simulator/catalog`
- `POST /api/simulator/simulate`
- `POST /api/simulator/imports/preview`
- `POST /api/simulator/imports/commit`
- Todas as rotas usam `requireApiUser()`, `Cache-Control: no-store` e `X-Robots-Tag: noindex, nofollow`.
