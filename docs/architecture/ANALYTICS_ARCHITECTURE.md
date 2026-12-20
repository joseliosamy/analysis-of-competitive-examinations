# Arquitetura do Motor de Analytics e Pesquisa — `ANALYTICS_ARCHITECTURE.md`

## 1. Fluxo de Consulta Analítica (Consolidação Multi-Nível)

```mermaid
flowchart LR
    REQ["Filtros da URL\n(prova, periodo, concurso, banca,\nmateria, no_taxonomia, resultado)"] --> AUTH["requireUser() -> userId"]
    AUTH --> FILTER["Resolucao de Escopo\n(Se no_taxonomia ativo, expande\ndescendentes via topic_node_closure)"]
    FILTER --> SQL["Query SQL Unica no Neon\n(JOIN exams + exam_questions +\nquestion_classifications + topic_node_closure\ncom COUNT(DISTINCT eq.id))"]
    SQL --> ENGINE["AssessmentEngine\n(Calcula %, precisao, taxa de resposta,\nnota liquida e trata denominador zero)"]
    ENGINE --> TREE["Montagem da Arvore Hierarquica\ne Ranking de Materias / Recorrencia"]
    TREE --> DTO["DTO Serializavel para\nDashboard, Painel de Materias ou Comparador"]
```

---

## 2. Consolidação Hierárquica em Todos os Níveis

O `AnalyticsService` suporta **6 recortes oficiais** sobre a mesma base de cálculo:
1. **Global (todas as provas do usuário)** com filtros opcionais de período, banca e concurso.
2. **Prova individual** (resumo completo + pontuação bruta/líquida + distribuição por matéria da prova).
3. **Por Matéria (`subjects`)**: consolida todas as questões cuja classificação principal pertença àquela matéria (diretamente ou via qualquer `topic_node` descendente).
4. **Por Assunto / Subassunto em qualquer profundidade (`topic_nodes`)**: consolida via `topic_node_closure` todos os descendentes até as folhas.
5. **Pendências de Classificação (`UNCLASSIFIED`)**: questões sem linha em `question_classifications` aparecem em agrupamento explícito `"Sem classificação"` — nunca somadas a nenhum assunto específico (`BR-016`).
6. **Erros Recorrentes (`FR-036`)**: identifica nós de taxonomia onde há `INCORRECT` em **≥ 2 provas distintas** (`COUNT(DISTINCT exam_id) >= 2`), ranqueados por um índice de prioridade transparente:
   $$\text{Prioridade} = (\text{Taxa de Erro}) \times \log_2(1 + \text{Total de Questões no Assunto}) \times (\text{Provas com Erro})$$
   Essa fórmula prioriza assuntos onde o candidato erra com frequência e recorrência, evitando que um único erro isolado (`0/1`) domine o topo da lista.

---

## 3. Regras Arquiteturais Contra Duplicidade

- **No MVP:** O índice único parcial `UNIQUE (exam_question_id) WHERE is_primary = true` garante estruturalmente no PostgreSQL que cada questão tenha no máximo uma classificação principal.
- **No Roll-up SQL:** Mesmo assim, toda query de consolidação por `ancestor_id` ou `subject_id` utiliza **`COUNT(DISTINCT eq.id)`** (e deduplicação de IDs ao somar pontos), blindando o motor contra contagem dupla tanto hoje quanto quando classificações secundárias (`FR-024`) forem ativadas no futuro.
- **Mudança de classificação:** Como a consolidação lê diretamente de `question_classifications` + `topic_node_closure`, alterar o assunto de uma questão ou mesclar dois assuntos atualiza imediatamente todos os níveis ancestrais.

---

## 4. Comparabilidade entre Provas Heterogêneas (`HistoryService`)

Ao comparar 2 a 4 provas selecionadas pelo usuário (`UF-D`):
- **Eixo primário normalizado:** Aproveitamento Geral (`%`), Precisão nas Respondidas (`%`), Taxa de Resposta (`%`) e variação absoluta em pontos percentuais (**`p.p.`**).
- **Pontuação Líquida contextualizada:** Exibida separadamente por prova como `nota / nota_máxima` acompanhada de badge da regra (ex.: *"+1/-1"* vs *"+1/0"*). O sistema **nunca** soma nem calcula média aritmética direta de pontuações líquidas entre provas com regras incompatíveis (`BR-009`, `BR-021`).
- **Matérias/assuntos não comuns:** Exibem `—` na prova em que não ocorreram (e variação `—` quando não há base em ambas as pontas), nunca `0%`.

---

## 5. Arquitetura de Busca e Filtragem (`SearchService`)

Executada 100% no **Neon PostgreSQL** sem motor de busca externo (`ADR-009`, `DEC-10`):
- **Pesquisa por texto livre (`q`):**
  - Provas: `ILIKE` / `pg_trgm` sobre `exams.name`, `exams.board`, `exams.contest_name`.
  - Taxonomia: `pg_trgm` sobre `subjects.name` e `topic_nodes.normalized_name`, reconstruindo o **caminho completo** (`Direito Previdenciário > Benefícios > ... > Salário-família`) via `topic_node_closure` para desambiguação imediata de nós homônimos.
  - Questões: correspondência exata por `question_number` (quando `q` for numérico) e Full-Text Search em português (`to_tsvector('portuguese', coalesce(statement, '')) @@ websearch_to_tsquery('portuguese', :q)`).
- **Filtro hierárquico:** Quando o usuário filtra por um assunto (ex.: *Benefícios*), o SQL aplica `EXISTS (SELECT 1 FROM topic_node_closure c WHERE c.ancestor_id = :topicNodeId AND c.descendant_id = qc.topic_node_id)`, recuperando a categoria e toda a sua subárvore sem recursão em runtime.

---

## 6. Estratégia de Performance e Cache

- **Estratégia inicial (sem materialização prematura):** Queries SQL agregadas únicas com os índices de `DATA_MODEL.md` + `topic_node_closure` atendem confortavelmente bases de até 10.000–20.000 questões por usuário em < 200–400 ms (`NFR-001`).
- **Cache leve:** Apenas `unstable_cache` / `revalidateTag` do Next.js escopado por `userId` para evitar recomputar o dashboard em navegações repetidas sem mutação, invalidado sincronamente em toda escrita.
- **Gatilho objetivo para otimização futura:** Caso telemetria futura mostre p95 > 500 ms em usuários com > 50.000 questões, introduzir tabela de agregados por `(exam_id, topic_node_id)` atualizada na mesma transação de mutação da prova — sem alterar contratos de API ou UI.
