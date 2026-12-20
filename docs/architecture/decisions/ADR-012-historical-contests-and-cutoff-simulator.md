# ADR-012: Base Histórica de Concursos e Simulador de Nota de Corte em Módulo Independente

- **Status:** Aceito (Marco 9.1)
- **Data:** 2026-12-20
- **Contexto:** O usuário solicitou a evolução do item documentado no Marco 9 para um módulo funcional (**Marco 9.1**) que contextualize o desempenho pessoal frente a resultados históricos verificáveis de concursos públicos (notas de corte, classificações e convocações), com alimentação progressiva assistida por IA externa e sem prometer aprovação ou convocação.

## Decisão

1. **Módulo e Schema Independentes (`src/modules/cutoff-simulator/`):**
   - Mantém separação estrita entre prova/questões do usuário (`exams`, `exam_questions`) e base histórica de certames (`historical_contests`, `contest_roles`, `contest_localities`, `contest_modalities`, `contest_vacancies`, `contest_cutoff_observations`, `contest_summons_events`, `contest_score_distributions`, `contest_sources`, `historical_import_batches`).
2. **Ingestão Segura Versionada (Sem Escrita Irrestrita por IA):**
   - Utiliza contrato JSON dedicado (`historical_contest_data_schema_version: "1.0"`), validação anti-PII (LGPD), pré-visualização obrigatória, bloqueio de fonte secundária como oficial verificada, detecção de hash duplicado e commit transacional ACID com versionamento/superseding (`is_current = false`, `SUPERSEDED`).
3. **Rigor Conceitual e Estatístico:**
   - Separa nota mínima eliminatória, vagas imediatas, cadastro de reserva, último classificado, último convocado, último nomeado e último empossado.
   - Recusa estimativa de posição quando não existe distribuição anonimizada real (`>= 3` pontos) e nunca gera probabilidades fictícias de aprovação ou convocação.
4. **Minimização de Dados (LGPD):**
   - Proíbe armazenamento de nomes, CPF, RG ou inscrições de candidatos na base histórica e não persiste a escolha de modalidade de concorrência do usuário.

## Consequências

- **Positivas:** Evolução incremental segura sem acoplar regras externas ao motor de avaliação; alta confiabilidade documental e transparência total perante o candidato.
- **Trade-offs:** A base inicia vazia até que lotes pesquisados e verificados sejam importados, evitando dados fictícios ou scraping frágil.
