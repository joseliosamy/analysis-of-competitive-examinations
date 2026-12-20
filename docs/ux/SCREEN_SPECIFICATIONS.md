# Especificação Funcional e Visual das Telas — `SCREEN_SPECIFICATIONS.md`

Este documento especifica layout, componentes, hierarquia de informação, interações e estados das **7 telas oficiais** da plataforma.

---

## Tela 1 — Dashboard Geral (`/dashboard`)

- **Objetivo:** Visão panorâmica imediata do desempenho consolidado e direcionamento para os pontos críticos.
- **Composição (de cima para baixo):**
  1. **Cabeçalho + `FilterBar`:** Título *"Dashboard"*, botão primário *"Importar Análise"*, filtros de escopo (Todas as provas / Prova específica, Período, Concurso, Banca).
  2. **Faixa de KPIs (Grid 4 colunas desktop / 2 tablet / 1–2 mobile):**
     - `MetricCard` 1: **Aproveitamento Geral (%)** + subtexto *"X acertos de Y válidas"* + tooltip da fórmula.
     - `MetricCard` 2: **Precisão nas Respondidas (%)** + **Taxa de Resposta (%)**.
     - `MetricCard` 3: **Questões Analisadas** (total + mini barra proporcional Acertos / Erros / Brancos / Anuladas).
     - `MetricCard` 4: **Provas Cadastradas** (ou **Pontuação Líquida** quando filtrada uma prova específica).
  3. **Banner Condicional de Atenção:** Exibido somente se houver questões `PENDING` ou `UNCLASSIFIED` no filtro ativo, com link direto para revisão.
  4. **Grade Analítica Principal (2 colunas `7/5` no desktop, empilhada em tablet/mobile):**
     - Esquerda: `ChartContainer` com **Gráfico de Evolução Temporal** (linha de Aproveitamento % e Precisão % ao longo das provas ordenadas por data + toggle de tabela acessível).
     - Direita: Card de **Matérias com Maior Dificuldade** e **Matérias com Melhor Desempenho** (tabs alternando ou duas listas compactas com barras de progresso e clique abrindo `/subjects/[id]`).
  5. **Bloco Inferior:** Card de **Assuntos com Erros Recorrentes** (top 5 subassuntos com caminho completo e botão *"Ver todos em Matérias"*).
- **Estados:** Skeletons em cada bloco via `<Suspense>`; `EmptyState` de onboarding se 0 provas; `EmptyState` com *"Limpar filtros"* se filtro zerado; `Alert` com *"Tentar novamente"* em erro.

---

## Tela 2 — Análise por Matéria (`/subjects` e `/subjects/[id]`)

- **Objetivo:** Explorar o desempenho por matéria e navegar recursivamente por assuntos e subassuntos em qualquer profundidade.
- **Composição:**
  1. **Cabeçalho + `FilterBar`:** Filtros por prova, período, concurso, banca, resultado e `SearchInput` para filtrar assuntos na árvore (ex.: `"Salário-família"`).
  2. **Controles da Árvore:** Botões *"Expandir 1 nível"*, *"Recolher tudo"*, toggle *"Mostrar categorias sem questões"* e indicador explícito *"Sem classificação"* (quando houver questões sem assunto).
  3. **Lista de `SubjectPerformancePanel`:**
     - Cada matéria aparece como um painel expansível contendo: indicador de cor da matéria, nome, badge de total de questões, contadores acessíveis (`Acertos`, `Erros`, `Em branco`, `Anuladas`), barra de progresso e percentual de aproveitamento + precisão.
     - Ao expandir a matéria, renderiza o componente `TaxonomyTree` recursivo: cada nó exibe seta de expansão (quando tem filhos), nome do assunto, contadores consolidados (roll-up sem contagem dupla), aproveitamento (`%`) e botão *"Ver questões"* (abrindo a lista paginada das questões daquela subárvore).
     - Suporta profundidade ilimitada (5, 8, 12+ níveis) com guias verticais sutis no desktop e drill-down com breadcrumb no mobile (`390px`).
- **Estados:** Estado vazio se sem matérias; nó sem questões marcado suavemente como `"0 questões — —"`; erro isolado recuperável.

---

## Tela 3 — Provas e Simulados (`/exams` e `/exams/[id]`)

- **Objetivo:** Cadastrar, pesquisar, filtrar, editar, excluir controladamente e inspecionar cada prova individualmente.
- **Tela de Listagem (`/exams`):**
  1. **Cabeçalho:** Título *"Provas e Simulados"*, botão primário *"Nova Prova"* e secundário *"Importar JSON"*.
  2. **Barra de Busca e Filtros:** Pesquisa por nome/banca/concurso + filtros por tipo de origem, banca, modalidade, estado (`DRAFT`, `INCOMPLETE`, `ANALYZED`, `CORRECTED`) e período.
  3. **Tabela Responsiva (Desktop/Tablet) / Cards (Mobile):** Colunas: Nome & Concurso, Banca, Data, Origem, Questões (`analisadas/previstas`), Aproveitamento (`%`), Pontuação Líquida (`pts / max` + badge da regra), Estado (`Badge`) e menu de ações (*Abrir*, *Importar JSON*, *Editar*, *Excluir*). Paginação no rodapé.
  4. **Modal/Formulário de Cadastro/Edição:** Metadados + seção clara de Regra de Pontuação (com seletor de Preset opcional, política de anuladas e preview textual da regra: *"Cada acerto soma +1, cada erro desconta -1, anuladas excluídas do denominador"*).
  5. **Modal de Exclusão Controlada (`UC-10`):** Exibe nome da prova, quantidade de questões que serão removidas, aviso de que a taxonomia compartilhada será preservada e botão destrutivo exigindo confirmação.
- **Tela de Detalhe da Prova (`/exams/[id]`):**
  - Breadcrumb (`Provas > Simulado INSS 04`), KPIs completos da prova (incluindo Pontuação Bruta e Líquida em destaque), aba **Desempenho por Matéria**, aba **Questões** (tabela paginada filtrável por status/matéria/pendência com botão de edição controlada em Drawer lateral) e aba **Histórico de Alterações** (`audit_events`).

---

## Tela 4 — Importação JSON (`/imports`)

- **Objetivo:** Conduzir o usuário passo a passo na ingestão segura de análises JSON sem jamais gravar dados antes da confirmação explícita.
- **Stepper Visual em 4 Etapas:** `1. Enviar JSON` → `2. Validação e Prévia` → `3. Resolver Categorias` → `4. Confirmação`.
  - **Passo 1 (Entrada):**
    - Banner colapsável *"Como gerar o JSON?"* com botão **"Copiar Prompt Mestre"** e **"Copiar com minha taxonomia atual"** (`FR-030`).
    - Seletor de destino: *"Criar nova prova a partir do JSON"* ou *"Vincular / atualizar prova existente"*.
    - Tabs: **Upload de Arquivo** (dropzone `.json` até 2 MB) ou **Colar JSON** (textarea monoespaçada). Botão *"Validar e Gerar Prévia"*.
  - **Passo 2 (Prévia e Validação):**
    - Cards de resumo preliminar calculado pelo backend (total, acertos, erros, brancos, anuladas, pendentes, aproveitamento estimado).
    - Alertas destacados para: **Erros bloqueantes** (com número da questão e campo exato), **Importação repetida** (`source_hash`) e **Prova existente** (escolha explícita entre cancelar ou modo `UPDATE_EXISTING`).
  - **Passo 3 (Resolução de Categorias Desconhecidas):**
    - Tabela limpa listando cada caminho novo encontrado no JSON (ex.: `Direito Previdenciário > Benefícios > Auxílio-reclusão`), quantidade de questões impactadas, sugestões similares encontradas (`pg_trgm`) e controle obrigatório por linha: **(a) Mapear para categoria existente** (seletor hierárquico) ou **(b) Criar nova categoria**.
  - **Passo 4 (Confirmação Final):**
    - Resumo do que será gravado (X questões, Y categorias novas, modo de gravação), checkbox consciente caso existam questões `PENDING` e ações **"Cancelar"** (descarta sem gravar) e **"Confirmar Importação"** (loading state + redirecionamento para `/exams/[id]`).
- **Aba Secundária — Histórico de Importações:** Tabela paginada dos lotes anteriores (`import_batches`) com data, versão do contrato, status, prova gerada e quantidade de questões.

---

## Tela 5 — Histórico e Comparação (`/history` e `/history/compare`)

- **Objetivo:** Acompanhar a evolução cronológica e comparar objetivamente 2 a 4 provas heterogêneas.
- **Visão Histórico (`/history`):**
  1. `FilterBar` (período, concurso, banca, tipo de origem).
  2. `ChartContainer` com **Gráfico de Evolução Temporal** interativo (aproveitamento %, precisão % e taxa de resposta).
  3. Lista cronológica de provas com checkboxes de seleção (barra flutuante inferior surge ao marcar 2 a 4 provas: *"2 provas selecionadas → Comparar provas"*).
- **Visão Comparador (`/history/compare`):**
  1. Cabeçalho mostrando as provas selecionadas (com badge de banca, data, total de questões e regra de pontuação) + seletor de métrica principal (*Aproveitamento %*, *Precisão %*, *Taxa de Resposta %*).
  2. Card de resumo comparativo (gráfico de barras agrupadas por matéria + nota líquida contextualizada `pts / max` por prova com aviso quando regras diferem).
  3. **Tabela Comparativa Expansível (Matéria → Assunto):** Colunas para cada prova selecionada + coluna **Variação (`p.p.`)** com seta verde (`+15,0 p.p.`), vermelha (`-5,0 p.p.`) ou neutra (`0,0 p.p.`), exibindo `—` quando a matéria/assunto não existiu em uma das provas (`BR-021`).

---

## Tela 6 — Gerenciamento de Taxonomia (`/taxonomy`)

- **Objetivo:** Criar, renomear, reorganizar (mover), mesclar duplicidades e auditar categorias de conhecimento em profundidade ilimitada.
- **Layout Mestre-Detalhe (2 colunas no desktop `5/7`, empilhado/drawer no mobile):**
  - **Painel Esquerdo (Navegação da Árvore):** `SearchInput` (busca com destaque de caminho completo), filtro *"Apenas sem questões"*, botão *"Nova Matéria"* e `TaxonomyTree` interativa exibindo contagem de questões por nó.
  - **Painel Direito (Inspetor da Categoria Selecionada):**
    - Breadcrumb com caminho completo + ID de referência interno (discreto).
    - Resumo rápido de desempenho e contagem de questões diretas vs na subárvore.
    - Ações claras: **Criar Subassunto**, **Renomear**, **Mover Categoria** (modal com seletor de novo pai bloqueando visualmente os próprios descendentes), **Mesclar com outra categoria** (modal explicando que todas as questões e subnós serão transferidos), **Arquivar / Excluir** (explicando bloqueio quando há filhos ou questões) e link **"Ver questões deste assunto"**.

---

## Tela 7 — Configurações (`/settings`)

- **Objetivo:** Oferecer apenas as configurações estritamente necessárias ao MVP, mantendo simplicidade operacional.
- **Seções (Tabs ou cards empilhados limpos):**
  1. **Perfil e Conta:** Nome de exibição, e-mail autenticado, alteração de senha e botão de encerrar sessão.
  2. **Aparência:** Seletor de tema (*Claro [Padrão]*, *Escuro*, *Seguir sistema*).
  3. **Presets de Regras de Pontuação (`FR-004`):** Lista simples de presets salvos do usuário (ex.: *Tradicional +1/0*, *Cebraspe +1/-1*) com ações de criar, editar e excluir preset para agilizar o cadastro de novas provas.
