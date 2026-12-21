# Ingestão da Base Histórica de Concursos — `HISTORICAL_DATA_INGESTION.md`

Este documento descreve o pipeline ETL reutilizável criado no **Marco 9.1 (Complementar)** para auditar, validar, simular (`dry-run`) e importar com idempotência pacotes históricos gerados por pesquisa assistida por IA (`concurso-analytics-data-package.zip`).

---

## 1. Execução Operacional

```powershell
# 1. Simulação segura (zero gravações no banco oficial)
npm.cmd run import:historical -- --dir <pasta_extraida> --dry-run

# 2. Carga real no ambiente de desenvolvimento (bloqueada se NODE_ENV=production)
npm.cmd run import:historical -- --dir <pasta_extraida> --commit --user-email <email>
```

> **Proteção de Produção:** O script `scripts/import-historical-package.ts` recusa executar `--commit` se `NODE_ENV === 'production'` ou se nenhum banco de desenvolvimento estiver configurado. Nenhum arquivo bruto ou ZIP deve ser colocado em `public/` ou versionado no Git (`data/incoming/` e `data/staging/` estão no `.gitignore`).

---

## 2. Reutilização e Extensões Aditivas do Schema (`drizzle/0006_clever_the_twelve.sql`)

Todas as 10 tabelas do Marco 9.1 foram reaproveitadas, com adições mínimas e não destrutivas:
- **Colunas de rastreabilidade (`external_key`)** adicionadas em `historical_contests`, `contest_sources`, `contest_roles`, `contest_localities`, `contest_vacancies`, `contest_cutoff_observations` e `contest_summons_events` para idempotência natural.
- **Nulabilidade honesta:** `role_id` opcional em `contest_vacancies` (totais multi-cargo) e `contest_summons_events`, e `event_date` opcional em `contest_summons_events` (sem datas sintéticas quando a precisão é apenas mês/ano).
- **Novos tipos de referência:** `STATE_SUMMARY_CUTOFF` e `HISTORICAL_REFERENCE_SCORE` em `contest_cutoff_observations`.
- **2 novas tabelas aditivas:**
  - `contest_scoring_rules`: regras de pontuação históricas (`formula`, `max_score`, `min_score`, `weights_json`, `comparability_class`).
  - `historical_staging_records`: preserva classificações agregadas (sem par individual posição+nota), pendências, inconsistências, duplicidades e concursos sem ano definido — zero descarte silencioso e zero poluição das tabelas oficiais do simulador.

---

## 3. Regras de Qualidade e Segurança Aplicadas

1. **Anti-PII (LGPD):** Varredura automática bloqueando `cpf`, `rg`, `candidate_name`, `inscricao`, `email`, `phone`, `telefone`.
2. **Sem Promoção Indevida de Fonte:** Todas as `51` notas de referência do pacote atual derivam de `fonte_secundaria` e foram gravadas estritamente com `verification_status = 'SECONDARY'`.
3. **Sem Datas ou Anos Inventados:** `amprev_2026_comissao` (sem `exam_year` nem `notice_year`) foi encaminhado para `historical_staging_records` (`PENDING_ITEM`), e eventos de precisão mensal mantêm `event_date = NULL`.
4. **Idempotência Transacional:** Reexecuções do mesmo pacote pulam todos os registros já persistidos por `(user_id, external_key)` dentro de `withTransaction` + `pg_advisory_xact_lock`.
