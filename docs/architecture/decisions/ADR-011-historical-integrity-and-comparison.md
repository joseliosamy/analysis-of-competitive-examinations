# ADR-011: Integridade Histórica por Snapshots Append-Only e Comparabilidade Estrita entre Provas

- **Status:** Aceito (Marco 9)
- **Data:** 2026-12-20
- **Contexto:** O módulo de Histórico, Comparação e Evolução precisa garantir que: (1) alterações posteriores em gabaritos, anulações, regras de pontuação ou taxonomia não adulterem silenciosamente resultados históricos já registrados; (2) comparações entre simulados e provas de bancas distintas não induzam conclusões falsas somando ou equiparando notas brutas de escalas incompatíveis; e (3) o gerenciamento permita reiniciar uma avaliação pessoal sem destruir o cadastro da prova e seu gabarito oficial.

## Decisão

1. **Snapshots Imutáveis Append-Only (`exam_evaluations`):**
   - Cada conclusão de avaliação ou retificação controlada após avaliação grava um novo registro imutável em `exam_evaluations` contendo `exam_version`, `engine_version`, `trigger_reason`, `official_answers_hash` (SHA-256 canônico), `scoring_snapshot_json`, `summary_json` e `details_snapshot_json` (resultados por questão e caminho taxonômico no momento da avaliação).
   - Snapshots anteriores nunca são sobrescritos por edições subsequentes; toda mutação gera adicionalmente trilha em `audit_events` (`before_json` / `after_json`).

2. **Guarda Obrigatória de Comparabilidade (`BR-009` / `BR-021`):**
   - O comparador (`2` a `4` provas) avalia assinaturas completas de regra de pontuação, pesos, quantidade de questões e nota máxima. Quando incompatíveis, bloqueia equivalência direta de notas brutas, lista explicitamente os motivos da incompatibilidade e prioriza métricas percentuais matematicamente válidas (`Aproveitamento %`, `Precisão %`, `Taxa de Resposta %`) com variações separadas em **pontos percentuais (`p.p.`)** e **variação relativa (`%`)**.
   - O pareamento de matérias, assuntos e subassuntos ocorre exclusivamente por **UUIDs estáveis** (`subject_id`, `topic_node_id`), renderizando `—` (`null`) quando um conteúdo não foi cobrado em determinada prova.

3. **Diagnóstico Determinístico com Piso Mínimo de Amostra:**
   - Tanto a tendência temporal (`>= 3` avaliações válidas) quanto o diagnóstico de dificuldades recorrentes (`>= 2` avaliações distintas e `>= 4` questões válidas) exigem piso mínimo explícito, classificando amostras menores como `INSUFFICIENT_DATA`.

4. **Separação entre Prova Cadastrada e Tentativa Pessoal:**
   - A operação `resetPersonalEvaluation` limpa apenas respostas do usuário e snapshots da tentativa, preservando a prova, suas questões, o gabarito oficial e a taxonomia; já a exclusão definitiva da prova exige `{ confirm: true }` e mantém intacta a árvore taxonômica compartilhada (`ON DELETE RESTRICT` / não-cascata sobre `subjects` e `topic_nodes`).

## Consequências

- **Positivas:** Reprodutibilidade integral de avaliações passadas, zero distorção matemática entre bancas distintas (ex.: Cebraspe `+1/-1` vs FCC `+1/0`), proteção contra falsos diagnósticos em amostras de 1 questão e total rastreabilidade em auditoria.
- **Trade-offs:** Pequeno custo adicional de armazenamento JSONB em `exam_evaluations.details_snapshot_json` (poucos kilobytes por conclusão de prova), amplamente compensado pela imutabilidade histórica sem complexidade de event-sourcing completo.
