# Análise de Lacunas de Produto e Requisitos — `PRODUCT_GAP_ANALYSIS.md`

## 1. Visão Geral do Gap

- **Estado Atual:** 0% implementado (repositório greenfield vazio).
- **Estado Alvo (MVP):** Plataforma web responsiva (Next.js + Neon PostgreSQL na Vercel) para concurseiros cadastrarem provas/simulados, importarem análises de questões via JSON validado (gerado externamente por IA, **sem API de IA integrada no MVP**), navegarem por uma hierarquia dinâmica de assuntos de profundidade ilimitada e acompanharem sua evolução analítica.

---

## 2. Levantamento de Requisitos por Domínio

### 2.1. Question Bank (Banco de Questões)
**Gap atual:** 100% a construir.

**Requisitos funcionais essenciais:**
- **RF-QB-01 — Tipos de questão:** Suportar nativamente `MULTIPLE_CHOICE` (2 a 5+ alternativas, ex.: A–E) e `TRUE_FALSE` (Certo/Errado — padrão Cebraspe/CESPE).
- **RF-QB-02 — Identificação única:** Número/ordem inequívoco da questão dentro da prova (`UNIQUE(exam_id, question_number)`), além de identificador opcional de código da banca/caderno.
- **RF-QB-03 — Conteúdo rico estruturado:** Enunciado completo, alternativas estruturadas (`letter`, `text`), gabarito oficial (`official_answer`), resposta marcada pelo candidato (`selected_answer`, opcional para em branco), flag `is_annulled`, justificativa/comentário trazido pela IA e tags opcionais (ex.: "jurisprudência", "lei seca", "pegadinha").
- **RF-QB-04 — Classificação multi-assunto:** Permitir associar uma questão a 1 ou mais nós da taxonomia (com 1 nó principal e eventuais nós secundários), preservando deduplicação nos cálculos agregados.
- **RF-QB-05 — Retificação de gabarito:** Permitir alterar gabarito (preliminar → definitivo) ou marcar anulação posteriormente, recalculando automaticamente os indicadores da prova e do dashboard.

### 2.2. Assessment Engine (Motor de Avaliação e Pontuação)
**Gap atual:** 100% a construir.

**Requisitos funcionais essenciais:**
- **RF-AE-01 — Classificação determinística de cada questão:**
  1. Se `is_annulled === true` → status `ANNULLED`.
  2. Senão, se `selected_answer == null || selected_answer === ""` → status `BLANK`.
  3. Senão, se `selected_answer === official_answer` → status `CORRECT`.
  4. Senão → status `WRONG`.
- **RF-AE-02 — Regras configuráveis por prova/banca (`ScoringConfig`):**
  - `pointsPerCorrect` (padrão `1.0`, podendo variar por disciplina/bloco ou questão via `weight`).
  - `penaltyPerWrong` (ex.: `0` para FCC/FGV, `1.0` para Cebraspe 1 errada anula 1 certa, `0.5` ou `0.25` para bancas específicas).
  - `pointsPerBlank` (padrão `0`).
  - `annulledPolicy`:
    - `AWARD_ALL`: questão anulada soma os pontos integrais ao candidato (padrão de muitos editais brasileiros) e permanece no denominador de pontos máximos.
    - `EXCLUDE_FROM_TOTAL`: questão anulada é excluída do numerador e do denominador válido.
  - `allowNegativeScore`: booleano (`false` por padrão para nota líquida da prova/bloco com piso zero, ou `true` para diagnóstico puro).
- **RF-AE-03 — Métricas derivadas claras (sem ambiguidade estatística):**
  - **Aproveitamento Geral (%):** `acertos / total_questoes_validas` (deixando explícito no tooltip se anuladas entraram como ponto ou foram excluídas).
  - **Precisão nas Respondidas (%):** `acertos / (acertos + erros)` — indicador crucial em provas Cebraspe para saber se o candidato está chutando mal.
  - **Taxa de Abstenção (%):** `brancos / total_questoes_validas`.
  - **Nota Líquida vs Nota Máxima:** `net_score / max_score`.

### 2.3. Learning Analytics (Inteligência de Desempenho)
**Gap atual:** 100% a construir.

**Requisitos funcionais essenciais:**
- **RF-LA-01 — Consolidação hierárquica (Roll-up):** Todo nó da árvore de taxonomia exibe: total de questões (diretas + descendentes, deduplicadas), acertos, erros, brancos, anuladas, % de aproveitamento e % de precisão.
- **RF-LA-02 — Evolução temporal:** Série histórica de provas/simulados ordenada por `taken_at`, exibindo evolução da nota líquida (%) e aproveitamento geral, com filtro por matéria ou banca.
- **RF-LA-03 — Comparação entre simulados:** Seleção de 2 a 4 provas/simulados lado a lado comparando pontuação geral e delta por matéria/assunto (`+8,5%`, `-4,2%`).
- **RF-LA-04 — Priorização de revisão ("Onde estudar agora"):** Ranking de assuntos críticos ponderado por **volume de erros + baixa taxa de acerto + incidência (quantidade de questões)**, evitando que um assunto com `0/1` (0%) ofusque um assunto recorrente com `6/20` (30%).
- **RF-LA-05 — Diagnóstico de padrão de erro:** Quando a análise JSON trouxer metadados opcionais (ex.: `errorType`: desconhecimento, interpretação, desatenção, pegadinha), consolidar causas raiz dos erros por matéria.

### 2.4. Taxonomia Dinâmica de Profundidade Variável
**Gap atual:** 100% a construir.

**Requisitos funcionais essenciais:**
- **RF-TX-01 — Profundidade arbitrária:** Suportar caminhos como `["Direito Previdenciário", "Benefícios", "Benefícios em espécie", "Salário-família", "Requisitos para concessão"]` (5 níveis) ou cadeias ainda mais profundas sem alterar schema ou UI.
- **RF-TX-02 — Gestão completa da árvore:** Criar, renomear, mover (reparenting), **mesclar nós duplicados (Merge)** e arquivar.
- **RF-TX-03 — Mitigação de duplicidade semântica (crítico para dados vindos de IA):**
  - A IA externa frequentemente varia grafias entre provas (ex.: *"Salário-família"* vs *"Salário Família"* vs *"Salario familia"*).
  - Na prévia de importação, normalizar nomes (lowercase, sem acentos, pontuação padronizada) e sugerir via similaridade (`pg_trgm` / Levenshtein) mapear um caminho "novo" para um nó já existente no banco do usuário antes de criar duplicatas!

### 2.5. Data Ingestion (Importação JSON — Sem API de IA no MVP)
**Gap atual:** 100% a construir.

**Fluxo obrigatório de 6 passos:**
1. **Prompt Mestre + Contrato JSON Versionado (`docs/contracts/exam-import-v1.schema.json`):** Fornecer dentro da própria aplicação (botão "Copiar Prompt Mestre para ChatGPT/Gemini") o prompt exato e o exemplo do JSON v1 para minimizar erros de formatação da IA externa.
2. **Entrada na UI:** Upload de arquivo `.json` (drag & drop) **ou** colagem direta em editor/textarea com destaque de sintaxe.
3. **Validação no Backend:** Endpoint `/api/imports/preview` valida tamanho, JSON sintático, schema Zod `v1`, regras semânticas (números duplicados, gabaritos/alternativas válidas) e calcula `source_hash` para avisar se o mesmo JSON já foi importado.
4. **Prévia Interativa (Diff & Resolução):**
   - Exibe metadados da prova, contagem prevista (acertos/erros/brancos/anuladas) e nota preliminar.
   - Destaca **novas matérias/assuntos que serão criados** e permite ao usuário **remapeá-los para assuntos já existentes** (anti-duplicidade semântica) antes de confirmar.
   - Permite corrigir rapidamente inconsistências simples ou baixar relatório de erros por linha/questão se inválido.
5. **Confirmação Explícita:** Botão "Confirmar Importação" dispara transação atômica no backend.
6. **Persistência & Redirecionamento:** Grava `import_batches`, novos nós de taxonomia, `exams`, `questions`, `question_taxonomy_nodes`, `exam_attempts` e `question_responses` em transação única e leva o usuário diretamente para a página analítica da prova recém-importada.

### 2.6. Dashboard, UX e Arquitetura da Informação
**Gap atual:** 100% a construir.

**Arquitetura de Informação recomendada (5 seções principais na Sidebar):**
1. **Visão Geral (`/dashboard`):** 4 KPIs principais (Aproveitamento Geral, Precisão nas Respondidas, Total de Questões Analisadas, Média nos Últimos Simulados), gráfico de evolução temporal, ranking de matérias e painel "Prioridades de Revisão".
2. **Provas & Simulados (`/exams`):** Lista com filtros (banca, ano, tipo), cadastro manual, detalhes da prova (resumo, desempenho por matéria da prova, lista filtrável de questões com revisão de gabarito) e **Comparador de Provas (`/exams/compare`)**.
3. **Importar Análise (`/imports`):** Assistente guiado (Prompt Mestre copiável → Colar/Enviar JSON → Prévia com resolução de taxonomia → Confirmação) + histórico de importações realizadas.
4. **Matérias & Assuntos (`/subjects`):** Painel de matérias com árvore hierárquica expansível (accordion/tree-table) exibindo barra de progresso, acertos/erros/brancos e drill-down até as questões reais daquele subassunto, além de ações de gestão (renomear, mover, mesclar).
5. **Banco de Questões (`/questions`):** Busca textual + filtros combinados (status, matéria, qualquer nó da árvore com descendentes, banca, prova) com paginação e revisão rápida de comentários.
