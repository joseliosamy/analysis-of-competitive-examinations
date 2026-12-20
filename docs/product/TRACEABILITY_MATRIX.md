# Matriz de Rastreabilidade — `TRACEABILITY_MATRIX.md`

Esta matriz conecta ponta a ponta todos os **Objetivos (`OBJ`)**, **Requisitos Funcionais (`FR-001` a `FR-040`)**, **Requisitos Não Funcionais (`NFR-001` a `NFR-014`)**, **Regras de Negócio (`BR-001` a `BR-024`)**, **Fluxos e Casos de Uso (`UF`/`UC`)**, **Critérios de Aceite (`AC`/`TC-MATH`)**, **Marcos de Implementação** e **Cenários de Teste Futuros**.

> **Nota sobre numeração de marcos:** Marco 0 = Auditoria (concluído); Marco 1 = PRD e Regras de Negócio (este marco); Marco 2 = Arquitetura, UX/UI e Planejamento Técnico; Marco 3 = Fundação, Auth, Banco Neon, Provas, Motor de Avaliação e Taxonomia; Marco 4 = Importação JSON, Edição Controlada, Auditoria e Gestão Avançada de Taxonomia; Marco 5 = Dashboard, Árvore Expansível, Evolução, Comparação e Busca Avançada; Marco 6+ = Evoluções *Could Have* e Polimento de Produção.

---

## 1. Rastreabilidade de Requisitos Funcionais (`FR-001` a `FR-040`)

| Objetivo(s) | Requisito | MoSCoW | Regra(s) de Negócio | Fluxo / Caso de Uso | Critério de Aceite | Marco Previsto | Cenário de Teste Futuro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `OBJ-10` | `FR-001` | Must | `BR-023` | `UC-09` | `AC-001` | Marco 3 | E2E Playwright: cadastro de conta e login bem-sucedido |
| `OBJ-10` | `FR-002` | Must | `BR-023` | `UC-09` | `AC-002` | Marco 3 | Integração/E2E: bloqueio de rota privada sem sessão e invalidação no logout |
| `OBJ-10` | `FR-003` | Must | `BR-023` | `UC-09` | `AC-003` | Marco 3 | Integração Segurança: acesso cruzado Usuário B → recurso do Usuário A retorna `403`/`404` |
| `OBJ-09` | `FR-004` | Should | `BR-005`, `BR-023` | `UF-A` / `UC-01` | `AC-004` | Marco 4 | E2E: criação e aplicação de preset Cebraspe em nova prova |
| `OBJ-08`, `OBJ-09` | `FR-005` | Must | `BR-005`, `BR-023` | `UF-A` / `UC-01` | `AC-005` | Marco 3 | Integração/E2E: cadastro de prova com todos os tipos de origem e estado `DRAFT` |
| `OBJ-09` | `FR-006` | Must | `BR-005`, `BR-006` | `UF-A` / `UC-01` | `AC-006` | Marco 3 | Integração: duas provas do mesmo concurso preservam regras independentes |
| `OBJ-08`, `OBJ-09` | `FR-007` | Must | `BR-020`, `BR-023` | `UF-A`, `UF-E` / `UC-01` | `AC-007` | Marco 3 | Integração: alteração de `scoringRule` dispara recálculo e estado `CORRECTED` |
| `OBJ-10` | `FR-008` | Must | `BR-020`, `BR-023` | `UC-10` | `AC-008` | Marco 3 | Integração: exclusão de prova remove questões vinculadas e preserva taxonomia compartilhada |
| `OBJ-08` | `FR-009` | Could | `BR-003`, `BR-020` | `UC-01` | `AC-009` | Marco 6+ | Integração: segunda tentativa na mesma prova preserva tentativa histórica |
| `OBJ-01`, `OBJ-09` | `FR-010` | Must | `BR-010`, `BR-011` | `UC-08` | `AC-010` | Marco 3 | Unitário/Integração: múltipla escolha 4 e 5 opções + Certo/Errado; rejeição de discursiva |
| `OBJ-01`, `OBJ-07` | `FR-011` | Must | `BR-001`, `BR-002`, `BR-004` | `UC-08` | `AC-011` | Marco 3 | Unitário: distinção exata entre `CORRECT`, `WRONG`, `BLANK`, `ANNULLED` e `PENDING` |
| `OBJ-05`, `OBJ-09` | `FR-012` | Must | `BR-003`, `BR-020` | `UF-E` / `UC-05` | `AC-012` | Marco 4 | Integração/E2E: retificação de gabarito propaga recálculo na prova, taxonomia e dashboard |
| `OBJ-07`, `OBJ-10` | `FR-013` | Must | `BR-002`, `BR-004`, `BR-016` | `UF-B` / `UC-08` | `AC-013` | Marco 3 | Unitário/UI: questão sem gabarito fica `PENDING` e fora de $N_v$ |
| `OBJ-08`, `OBJ-10` | `FR-014` | Should | `BR-020` | `UF-E` / `UC-05` | `AC-014` | Marco 4 | Integração: tabela `audit_logs` registra valor anterior e novo valor em retificações |
| `OBJ-01`, `OBJ-09` | `FR-015` | Must | `BR-001`–`BR-004` | `UF-B`, `UF-E` / `UC-02`, `UC-05` | `AC-015` | Marco 3 | Unitário Vitest: backend ignora resultado externo da IA e recalcula por gabarito |
| `OBJ-01`, `OBJ-07`, `OBJ-09` | `FR-016` | Must | `BR-001`, `BR-006` | `UF-A`, `UF-B` / `UC-01`, `UC-02` | `AC-016`, `TC-MATH-04` | Marco 3 | Unitário Vitest: políticas `EXCLUDE_FROM_TOTAL`, `AWARD_ALL` e `CUSTOM_POINTS` |
| `OBJ-01`, `OBJ-07`, `OBJ-09` | `FR-017` | Must | `BR-007`, `BR-008`, `BR-009` | `UF-C` / `UC-03` | `AC-017`, `TC-MATH-01`–`08` | Marco 3 | Unitário Vitest: suíte completa dos 8 cenários matemáticos e denominadores zero |
| `OBJ-09` | `FR-018` | Should | `BR-005`, `BR-007` | `UF-A` / `UC-01` | `AC-018` | Marco 4 | Unitário Vitest: pesos distintos por matéria/questão na nota bruta e líquida |
| `OBJ-03`, `OBJ-04` | `FR-019` | Must | `BR-012` | `UC-06` | `AC-019` | Marco 3 | Integração: criação e consulta de ramos assimétricos (1 nível e 5+ níveis) |
| `OBJ-03`, `OBJ-04` | `FR-020` | Must | `BR-013` | `UC-06` | `AC-020` | Marco 3 | Integração: dois nós `"Concessão"` em matérias diferentes mantêm IDs e métricas independentes |
| `OBJ-02`, `OBJ-03`, `OBJ-04` | `FR-021` | Must | `BR-015`, `BR-016` | `UF-C` / `UC-03`, `UC-06` | `AC-021` | Marco 3 | Integração SQL: roll-up em 5 níveis contabiliza cada questão exatamente 1 vez por ancestral |
| `OBJ-03`, `OBJ-04`, `OBJ-10` | `FR-022` | Must | `BR-013`, `BR-014` | `UC-06` | `AC-022` | Marco 4 | Integração: bloqueio de ciclo no `move`, bloqueio de delete em cascata e sucesso no `merge` |
| `OBJ-10` | `FR-023` | Should | `BR-016` | `UC-06` | `AC-023` | Marco 4 | Integração/UI: filtro de categorias vazias e listagem de questões `"Sem classificação"` |
| `OBJ-03`, `OBJ-04` | `FR-024` | Could | `BR-015` | `UC-06` | `AC-024` | Marco 6+ | Integração SQL: questão com classificação secundária no mesmo ramo conta 1x no roll-up |
| `OBJ-01`, `OBJ-10` | `FR-025` | Must | `BR-024` | `UF-B` / `UC-02` | `AC-025` | Marco 4 | E2E Playwright: upload de arquivo `.json` e colagem direta acionam o mesmo pipeline |
| `OBJ-09`, `OBJ-10` | `FR-026` | Must | `BR-002`, `BR-003`, `BR-011`, `BR-018` | `UF-B` / `UC-02` | `AC-026` | Marco 4 | Unitário/Integração: rejeição de JSON malformado, versão inválida e número duplicado |
| `OBJ-03`, `OBJ-04`, `OBJ-10` | `FR-027` | Must | `BR-017` | `UF-B` / `UC-02` | `AC-027` | Marco 4 | E2E: prévia detecta categoria desconhecida e exige escolha entre mapear ou criar |
| `OBJ-10` | `FR-028` | Must | `BR-018` | `UF-B` / `UC-02` | `AC-028` | Marco 4 | E2E/Integração: cancelamento na prévia mantém 0 registros gravados no banco |
| `OBJ-10` | `FR-029` | Must | `BR-018`, `BR-019` | `UF-B` / `UC-02` | `AC-029` | Marco 4 | Integração: rollback ACID em falha simulada + alerta de reimportação por `source_hash` |
| `OBJ-03`, `OBJ-10` | `FR-030` | Should | `BR-017`, `BR-024` | `UF-B` / `UC-02` | `AC-030` | Marco 4 | E2E: cópia do Prompt Mestre inclui a árvore de taxonomia atual do usuário |
| `OBJ-01`, `OBJ-02`, `OBJ-07`, `OBJ-10` | `FR-031` | Must | `BR-007`–`BR-009`, `BR-016` | `UF-C` / `UC-03` | `AC-031` | Marco 5 | E2E/Integração: KPIs do dashboard e ranking de matérias batem com cálculo oficial |
| `OBJ-02`, `OBJ-03`, `OBJ-04` | `FR-032` | Must | `BR-012`, `BR-015`, `BR-016` | `UF-C` / `UC-03` | `AC-032` | Marco 5 | E2E: expansão recursiva de matéria até o 5º nível exibindo métricas deduplicadas |
| `OBJ-05`, `OBJ-08` | `FR-033` | Must | `BR-007`, `BR-021` | `UF-C` / `UC-03` | `AC-033` | Marco 5 | E2E: gráfico de evolução ordenado por `takenAt` reage aos filtros aplicados |
| `OBJ-08`, `OBJ-10` | `FR-034` | Must | `BR-016` | `UF-C`, `UF-D` / `UC-03`, `UC-04` | `AC-034` | Marco 5 | E2E Visual: validação de todos os 8 estados de interface (vazio, erro, parcial, etc.) |
| `OBJ-05`, `OBJ-08`, `OBJ-09` | `FR-035` | Must | `BR-009`, `BR-021` | `UF-D` / `UC-04` | `AC-035` | Marco 5 | Integração/E2E: comparação de provas heterogêneas com delta em `p.p.` e `—` em ausências |
| `OBJ-06`, `OBJ-10` | `FR-036` | Should | `BR-015`, `BR-016` | `UF-C` / `UC-03` | `AC-036` | Marco 5 | Integração: ranking de erros recorrentes prioriza reincidência sobre erro isolado |
| `OBJ-02`, `OBJ-03`, `OBJ-07`, `OBJ-10` | `FR-037` | Must | `BR-022` | `UF-C`, `UF-D` / `UC-07` | `AC-037` | Marco 5 | Integração/E2E: interseção de múltiplos filtros combinados (banca + período + matéria + resultado) |
| `OBJ-03`, `OBJ-10` | `FR-038` | Must | `BR-022` | `UC-07` | `AC-038` | Marco 5 | Integração SQL: busca PostgreSQL por prova, banca, matéria, assunto e número de questão |
| `OBJ-03`, `OBJ-04`, `OBJ-10` | `FR-039` | Must | `BR-012`, `BR-013`, `BR-015` | `UF-C` / `UC-07` | `AC-039` | Marco 5 | Integração/E2E: busca por `"Salário-família"` exibe caminho completo e inclui descendentes |
| `OBJ-10` | `FR-040` | Could | `BR-007`, `BR-023` | `UC-03` | `AC-040` | Marco 6+ | Integração: exportação gera arquivo consistente com o dashboard e restrito ao usuário |

---

## 2. Rastreabilidade de Requisitos Não Funcionais (`NFR-001` a `NFR-014`)

| Objetivo(s) | Requisito | Categoria | Regra(s) Relacionada(s) | Fluxo / Escopo | Critério de Aceite | Marco Previsto | Validação / Teste Futuro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `OBJ-10` | `NFR-001` | Performance Dashboard | `BR-015` | `UF-C` / Global | `AC-NFR-01` | Marco 5 | Benchmark `EXPLAIN ANALYZE` (10k questões) + Lighthouse LCP |
| `OBJ-10` | `NFR-002` | Performance Importação | `BR-018` | `UF-B` / `UC-02` | `AC-NFR-02` | Marco 4 | Teste de carga unitário/integração com lote de 200 questões |
| `OBJ-04`, `OBJ-10` | `NFR-003` | Performance Árvore/Listas | `BR-012` | `UF-C` / `UC-03`, `UC-07` | `AC-NFR-03` | Marco 5 | Teste Playwright com árvore 500+ nós e paginação 2.000+ questões |
| `OBJ-10` | `NFR-004` | Responsividade | — | `UF-A`–`UF-E` | `AC-NFR-04` | Marcos 3–5 | Inspeção `/browser` e Playwright em `1440px`, `768px` e `390px` |
| `OBJ-10` | `NFR-005` | Acessibilidade (WCAG 2.2 AA) | `BR-008` | Global | `AC-NFR-05` | Marcos 3–5 | Auditoria `axe-core` + teste de navegação exclusiva por teclado |
| `OBJ-10` | `NFR-006` | Segurança Auth & Isolamento | `BR-023` | `UC-09` / Global | `AC-NFR-06` | Marco 3 | Suite de segurança: cookies, `401` sem sessão, anti-IDOR entre usuários |
| `OBJ-10` | `NFR-007` | Segurança Ingestão & XSS | `BR-018`, `BR-024` | `UF-B` / `UC-02` | `AC-NFR-07` | Marco 4 | Testes negativos: payload > 2 MB, > 300 questões, > 20 níveis e payload XSS |
| `OBJ-10` | `NFR-008` | Privacidade & SEO | `BR-023` | Global | `AC-NFR-08` | Marco 3 | Verificação de `X-Robots-Tag: noindex, nofollow` e `robots.txt` |
| `OBJ-10` | `NFR-009` | Credenciais & Backups | `BR-023` | Operação | `AC-NFR-09` | Marco 3 | Revisão de `.gitignore`, varredura de bundle cliente e configuração Neon |
| `OBJ-09`, `OBJ-10` | `NFR-010` | Transações ACID | `BR-018`, `BR-020` | `UF-B`, `UF-E` / `UC-02`, `UC-05`, `UC-10` | `AC-NFR-10` | Marcos 3–4 | Teste de rollback forçado no meio da transação |
| `OBJ-08`, `OBJ-10` | `NFR-011` | Anti-Duplicidade & Auditoria | `BR-011`, `BR-019`, `BR-020` | `UF-B`, `UF-E` | `AC-NFR-11` | Marcos 3–4 | Teste de constraint `UNIQUE(exam_id, question_number)` e detecção de hash |
| `OBJ-09`, `OBJ-10` | `NFR-012` | Manutenibilidade Modular | `BR-003` | `src/domain/*` | `AC-NFR-12` | Marco 3 | Verificação de fronteira de imports (`src/domain` sem React/Next/DB) |
| `OBJ-09`, `OBJ-10` | `NFR-013` | Testabilidade & CI | `BR-007` | Repositório | `AC-NFR-13` | Marco 3 | Pipeline GitHub Actions: lint + typecheck + Vitest (≥ 90% domínio) + build |
| `OBJ-10` | `NFR-014` | Versionamento Contratos & Migrations | `BR-024` | `UF-B` / DB | `AC-NFR-14` | Marcos 3–4 | Teste de rejeição de `schemaVersion` inválida + migrations SQL versionadas |

---

## 3. Verificação de Cobertura

- **Objetivos (`OBJ-01` a `OBJ-10`):** 10/10 cobertos (100%).
- **Requisitos Funcionais (`FR-001` a `FR-040`):** 40/40 mapeados com critérios de aceite (`AC-001` a `AC-040`) e cenários de teste (100%).
- **Requisitos Não Funcionais (`NFR-001` a `NFR-014`):** 14/14 mapeados com critérios de aceite (`AC-NFR-01` a `AC-NFR-14`) e métodos de validação (100%).
- **Regras de Negócio (`BR-001` a `BR-024`):** 24/24 referenciadas por requisitos e critérios de aceite (100%).
- **Testes Conceituais do Motor de Avaliação (`TC-MATH-01` a `TC-MATH-08`):** 8/8 vinculados a `FR-016`/`FR-017` e `AC-016`/`AC-017` (100%).
