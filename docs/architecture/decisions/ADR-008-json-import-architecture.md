# ADR-008: Arquitetura de Importação JSON (Sem API de IA no MVP)

- **Status:** Aceita (encerra `PEN-03` do Marco 1)
- **Data:** 2026-12-20

## 1. Contexto
O MVP será alimentado por análises JSON geradas externamente pelo usuário (ChatGPT/Gemini), exigindo validação rigorosa, resolução explícita de categorias desconhecidas, idempotência e rastreabilidade completa (`FR-025`–`FR-030`).

## 2. Problema
Como projetar um fluxo de importação confiável que impeça gravações parciais, repetição acidental e poluição da taxonomia por variações nominais da IA.

## 3. Alternativas Avaliadas
1. **Importação direta em 1 passo (upload → grava imediatamente).**
2. **Pipeline em 2 fases (`POST /api/imports/preview` + `POST /api/imports/commit`) com 9 camadas de validação, `import_batches` persistindo `raw_payload` JSONB e `source_hash` (SHA-256), sugestões `pg_trgm` na prévia e bulk insert ACID na confirmação.**

## 4. Decisão
Adotar a **Alternativa 2** com retenção integral de `raw_payload` JSONB em `import_batches` no MVP (teto de `2 MB` / `300` questões por lote) e lock otimista de status (`PREVIEWED` → `COMMITTED`) contra duplo clique.

## 5. Justificativa
- Garante `BR-017` (nenhuma categoria desconhecida é criada ou associada silenciosamente), `BR-018` (atomicidade tudo ou nada) e `BR-019` (detecção de repetição acidental diferenciada de importação corrigida).
- Bulk inserts transacionais reduzem 200+ round-trips para ~6–8 statements, cumprindo `NFR-002` (< 3 s).
- Manter `raw_payload` (~50–150 KB por prova de 120 questões) viabiliza auditoria total e reprocessamento futuro com custo desprezível de armazenamento.

## 6. Consequências
- Exige limpeza periódica ou status `CANCELLED` para prévia abandonada pelo usuário (sem impactar tabelas de domínio).

## 7. Riscos
- Payloads maliciosos ou excessivamente grandes. **Mitigação:** limite rígido de 2 MB, máximo 300 questões, máximo 20 níveis de caminho, Zod estrito e rate limiting.
