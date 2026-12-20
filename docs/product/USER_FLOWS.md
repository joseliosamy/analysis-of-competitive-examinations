# Fluxos de Utilização — `USER_FLOWS.md`

Este documento descreve e diagrama as cinco jornadas centrais do produto (`UF-A` a `UF-E`), incluindo caminhos alternativos e tratamento explícito de exceções.

---

## `UF-A` — Fluxo A: Cadastro de Prova

- **Objetivo:** Cadastrar uma nova prova ou simulado com seus metadados e regras de pontuação.
- **Ator:** Usuário autenticado (candidato).
- **Pré-condições:** Usuário autenticado na plataforma (`FR-001`, `FR-002`).
- **Etapas Principais:**
  1. Usuário acessa o módulo de Gerenciamento de Provas.
  2. Aciona "Nova Prova".
  3. Preenche nome, concurso (opcional), banca (opcional), data de realização, tipo de origem, descrição opcional e quantidade prevista de questões.
  4. Seleciona modalidade de avaliação (`Múltipla Escolha`, `Certo ou Errado` ou `Mista`) e configura as regras de pontuação (pontos por acerto, erro, branco, política de anulada e nota negativa).
  5. Submete o formulário; o backend valida os campos e persiste a prova com estado inicial `DRAFT`.
  6. O sistema exibe a tela da prova cadastrada, pronta para importação JSON ou cadastro manual de questões.
- **Alternativas:**
  - *A1:* Usuário aplica um preset salvo de regras de pontuação (`FR-004`) para preencher automaticamente os valores da banca.
  - *A2:* Usuário inicia o cadastro diretamente a partir do assistente de importação JSON (`UF-B`).
- **Exceções:**
  - *E1 — Validação de formulário:* Campos obrigatórios ausentes ou valores inválidos (ex.: data inválida, quantidade prevista <= 0) exibem mensagens vinculadas aos campos sem perder o preenchimento.
  - *E2 — Sessão expirada:* Sistema preserva estado seguro e solicita reautenticação.
  - *E3 — Erro de persistência:* Mensagem amigável com opção de tentar novamente; nenhum registro parcial é criado.
- **Resultado Esperado:** Prova persistida vinculada ao `user_id`, listada no histórico com estado `DRAFT` e configurada para cálculos futuros.

```mermaid
flowchart TD
    A1["Acessar Provas e Simulados"] --> A2["Clicar em Nova Prova"]
    A2 --> A3["Informar metadados da prova"]
    A3 --> A4["Configurar modalidade e regra de pontuacao"]
    A4 --> A5{"Dados validos?"}
    A5 -- "Nao" --> A6["Exibir erros de validacao por campo"]
    A6 --> A3
    A5 -- "Sim" --> A7["Salvar prova no backend com estado DRAFT"]
    A7 --> A8{"Persistencia OK?"}
    A8 -- "Nao" --> A9["Exibir erro amigavel com opcao de retentar"]
    A8 -- "Sim" --> A10["Abrir detalhe da prova cadastrada"]
```

---

## `UF-B` — Fluxo B: Importação JSON

- **Objetivo:** Importar a análise estruturada de uma prova gerada por IA externa, validar integralmente, resolver inconsistências/categorias desconhecidas na prévia e persistir de forma atômica.
- **Ator:** Usuário autenticado (candidato).
- **Pré-condições:** Usuário autenticado e de posse de um JSON gerado conforme o contrato padronizado.
- **Etapas Principais:**
  1. Usuário abre o módulo de Importação JSON.
  2. Seleciona uma prova já cadastrada ou opta por cadastrar uma nova prova com os metadados do JSON.
  3. Envia um arquivo `.json` (upload) ou cola o conteúdo JSON diretamente na interface.
  4. Backend valida limite de tamanho, sintaxe JSON, `schemaVersion`, schema estrutural, numeração única, respostas/gabaritos e compara categorias com a taxonomia do usuário.
  5. Sistema apresenta a **Prévia da Importação**: resumo numérico calculado pelo backend, lista de inconsistências/pendências (`PENDING`), alertas de duplicidade/prova existente e lista de **categorias desconhecidas**.
  6. Usuário resolve cada categoria desconhecida (mapeando para categoria existente ou aprovando criação de nova categoria/ramo) e corrige inconsistências necessárias.
  7. Usuário clica em "Confirmar Importação".
  8. Backend executa transação ACID salvando novas categorias, prova/questões/respostas, lote `import_batch` e recalculando indicadores.
  9. Sistema redireciona para o detalhamento da prova e atualiza o dashboard.
- **Alternativas:**
  - *A1 — Cancelamento na prévia:* Usuário cancela a operação; nada é persistido no banco.
  - *A2 — Importação corrigida:* Ao detectar prova já existente, usuário escolhe explicitamente aplicar como importação corrigida (`CORRECTED`), atualizando questões por número.
  - *A3 — Questões com `needsReview` / `PENDING`:* Usuário opta por confirmar a importação mesmo com questões marcadas como pendentes/sem classificação, que ficam claramente isoladas (`BR-016`) para revisão posterior.
- **Exceções:**
  - *E1 — Erro de sintaxe, tamanho (> 2 MB) ou versão incompatível:* Importação é bloqueada antes da prévia com indicação clara do erro.
  - *E2 — Duplicidade de número de questão no payload:* Bloqueia confirmação até correção do JSON ou edição na prévia.
  - *E3 — Importação repetida (mesmo hash):* Exibe alerta explícito exigindo confirmação ou cancelamento.
  - *E4 — Falha durante gravação:* Transação sofre rollback completo (`BR-018`); nenhum dado parcial é salvo e erro é exibido.
- **Resultado Esperado:** Prova importada atomicamente com rastreabilidade de lote, taxonomia consistente e dashboard atualizado.

```mermaid
flowchart TD
    B1["Abrir modulo de Importacao JSON"] --> B2["Selecionar prova existente ou criar nova"]
    B2 --> B3["Enviar arquivo JSON ou colar conteudo"]
    B3 --> B4["Backend valida sintaxe, tamanho, versao e schema"]
    B4 --> B5{"Validacao estrutural OK?"}
    B5 -- "Nao" --> B6["Exibir erros detalhados por campo ou questao"]
    B6 --> B3
    B5 -- "Sim" --> B7["Gerar Previa: resumo, pendencias e categorias desconhecidas"]
    B7 --> B8{"Usuario cancela?"}
    B8 -- "Sim" --> B9["Descartar previa sem gravar dados"]
    B8 -- "Nao" --> B10["Resolver categorias desconhecidas e inconsistencias"]
    B10 --> B11["Confirmar Importacao"]
    B11 --> B12["Executar transacao ACID no backend"]
    B12 --> B13{"Transacao concluida?"}
    B13 -- "Nao" --> B14["Executar rollback integral e informar erro"]
    B13 -- "Sim" --> B15["Atualizar dashboard e abrir resumo da prova"]
```

---

## `UF-C` — Fluxo C: Consulta de Desempenho no Dashboard e Navegação Hierárquica

- **Objetivo:** Consultar indicadores gerais de desempenho e aprofundar o diagnóstico recursivamente por matéria, assunto e subassunto.
- **Ator:** Usuário autenticado (candidato).
- **Pré-condições:** Usuário autenticado; ao menos uma prova analisada para visualização de dados (caso contrário, exibe estado vazio orientativo).
- **Etapas Principais:**
  1. Usuário acessa o Dashboard Geral.
  2. Visualiza os indicadores consolidados (total de provas, questões, acertos, erros, em branco, anuladas, aproveitamento geral, precisão, taxa de resposta, pontuação líquida quando aplicável), gráfico de evolução e matérias críticas/melhores.
  3. Opcionalmente aplica filtros (prova, período, concurso, banca, resultado).
  4. Seleciona uma matéria e expande seu painel para visualizar totais e lista de assuntos de 1º nível.
  5. Expande recursivamente os assuntos até o subassunto desejado (ex.: *Direito Previdenciário → Benefícios → Benefícios em espécie → Salário-família → Requisitos para concessão*).
  6. Consulta os indicadores consolidados (roll-up sem contagem dupla) e acessa as questões correspondentes ao nó selecionado.
- **Alternativas:**
  - *A1 — Busca direta:* Usuário pesquisa `"Salário-família"` na busca avançada e navega diretamente para o caminho completo e suas métricas.
  - *A2 — Uso em mobile (`390px`):* Usuário navega progressivamente por níveis com breadcrumb para evitar excesso de indentação horizontal.
- **Exceções:**
  - *E1 — Sem provas cadastradas:* Exibe estado vazio com CTA para cadastrar prova ou importar JSON.
  - *E2 — Filtros sem resultados:* Exibe estado vazio explicativo com botão "Limpar filtros".
  - *E3 — Dados parcialmente classificados ou pendentes:* Exibe banner informativo destacando quantas questões estão sem classificação ou pendentes.
  - *E4 — Erro de consulta:* Exibe estado de erro isolado no widget/página com botão "Tentar novamente".
- **Resultado Esperado:** Candidato identifica com precisão onde está perdendo pontos em qualquer nível da hierarquia.

```mermaid
flowchart TD
    C1["Acessar Dashboard Geral"] --> C2{"Possui provas analisadas?"}
    C2 -- "Nao" --> C3["Exibir estado vazio com acao de Importar ou Cadastrar"]
    C2 -- "Sim" --> C4["Carregar KPIs gerais, evolucao e ranking de materias"]
    C4 --> C5["Aplicar filtros opcionais: periodo, banca, prova, resultado"]
    C5 --> C6{"Ha resultados no filtro?"}
    C6 -- "Nao" --> C7["Exibir estado vazio com botao Limpar filtros"]
    C6 -- "Sim" --> C8["Expandir painel de uma Materia"]
    C8 --> C9["Expandir Assuntos e Subassuntos recursivamente"]
    C9 --> C10["Consultar metricas consolidadas e questoes do nivel"]
```

---

## `UF-D` — Fluxo D: Histórico e Comparação de Provas

- **Objetivo:** Comparar desempenho entre duas ou mais provas/simulados para identificar evolução ou regressão por matéria e assunto.
- **Ator:** Usuário autenticado (candidato).
- **Pré-condições:** Usuário autenticado com pelo menos 2 provas analisadas cadastradas.
- **Etapas Principais:**
  1. Usuário acessa o módulo de Histórico de Provas.
  2. Filtra opcionalmente por período, concurso, banca ou tipo de origem.
  3. Seleciona duas ou mais provas para comparação (ex.: *Simulado 1* e *Simulado 2*).
  4. Escolhe o indicador principal de comparação (Aproveitamento Geral `%` como padrão, Precisão `%`, Taxa de Resposta `%` ou Pontuação Líquida contextualizada).
  5. Sistema apresenta tabela e visualização comparativa lado a lado por matéria (com expansão por assunto) exibindo a variação em pontos percentuais (`p.p.`) e destaque visual de melhoria ou regressão.
- **Alternativas:**
  - *A1 — Comparação de mais de 2 provas:* Exibe série comparativa ordenada cronologicamente indicando delta entre a primeira e a última selecionada e variações intermediárias.
- **Exceções:**
  - *E1 — Menos de 2 provas disponíveis:* Botão de comparação informa claramente o requisito mínimo de 2 provas.
  - *E2 — Provas com matérias diferentes:* Matérias/assuntos presentes em apenas uma das provas exibem `—` na prova ausente e não distorcem a variação (`BR-021`).
  - *E3 — Provas com regras de pontuação diferentes:* Interface sinaliza explicitamente a diferença de regra ao exibir a pontuação líquida, mantendo percentuais como eixo principal de comparação.
- **Resultado Esperado:** Candidato visualiza de forma objetiva em quais matérias e assuntos evoluiu ou regrediu entre simulados.

```mermaid
flowchart TD
    D1["Acessar Historico de Provas"] --> D2["Aplicar filtros opcionais de periodo, banca ou concurso"]
    D2 --> D3["Selecionar 2 ou mais provas para comparar"]
    D3 --> D4{"Pelo menos 2 provas selecionadas?"}
    D4 -- "Nao" --> D5["Exibir orientacao para selecionar no minimo 2 provas"]
    D4 -- "Sim" --> D6["Escolher indicador comparativo principal"]
    D6 --> D7["Calcular tabela e grafico comparativo por materia e assunto"]
    D7 --> D8["Exibir percentuais, variacao em p.p. e nota liquida contextualizada"]
```

---

## `UF-E` — Fluxo E: Correção Controlada de Informações

- **Objetivo:** Corrigir resposta marcada, gabarito oficial, situação de anulação ou classificação de uma questão existente e propagar o recálculo de maneira rastreável.
- **Ator:** Usuário autenticado (candidato).
- **Pré-condições:** Prova e questão já cadastradas pertencentes ao usuário autenticado.
- **Etapas Principais:**
  1. Usuário abre a prova desejada no histórico ou localiza a questão via busca avançada.
  2. Abre o painel de edição controlada da questão.
  3. Altera o campo necessário (ex.: retifica gabarito oficial de `B` para `C`, marca questão como anulada, preenche resposta pendente ou altera classificação taxonômica) e informa motivo opcional.
  4. Confirma a alteração.
  5. Backend valida consistência, executa transação ACID salvando a questão, registrando evento no histórico de alterações, atualizando o estado da prova (`CORRECTED` se já analisada) e recalculando todos os indicadores afetados.
  6. Interface exibe confirmação e novos indicadores atualizados na prova e no dashboard.
- **Alternativas:**
  - *A1 — Retificação em lote via importação corrigida:* Usuário importa um novo JSON corrigido para a mesma prova (`UF-B` alternativa A2).
  - *A2 — Alteração de regra de pontuação da prova:* Usuário edita `scoringRule` da prova (`FR-006`/`FR-007`), disparando recálculo de todas as questões daquela prova.
- **Exceções:**
  - *E1 — Valor inválido:* Tentar definir `officialAnswer` fora das alternativas da questão é rejeitado com mensagem clara.
  - *E2 — Falha de transação:* Rollback completo preserva o estado anterior sem inconsistência.
- **Resultado Esperado:** Dados corrigidos com integridade, métricas sincronizadas em toda a plataforma e alteração rastreável no histórico.

```mermaid
flowchart TD
    E1["Abrir prova ou localizar questao via busca"] --> E2["Selecionar questao para edicao controlada"]
    E2 --> E3["Alterar resposta, gabarito, anulacao ou classificacao"]
    E3 --> E4["Confirmar alteracao"]
    E4 --> E5{"Alteracao valida?"}
    E5 -- "Nao" --> E6["Exibir erro de validacao sem alterar registro"]
    E5 -- "Sim" --> E7["Transacao ACID: atualizar questao, registrar auditoria e recalcular"]
    E7 --> E8["Atualizar estado da prova para CORRECTED e exibir novas metricas"]
```
