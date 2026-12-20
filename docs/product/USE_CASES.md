# Casos de Uso Detalhados — `USE_CASES.md`

Este documento detalha os **10 casos de uso (`UC-01` a `UC-10`)** que operacionalizam todos os requisitos funcionais do sistema.

---

## `UC-01` — Cadastrar e Configurar Prova ou Simulado
- **Requisitos:** `FR-005`, `FR-006`, `FR-007` | **Fluxo:** `UF-A`
- **Ator:** Usuário autenticado.
- **Objetivo:** Registrar uma avaliação com sua origem, modalidade e regras de pontuação.
- **Pré-condições:** Sessão autenticada ativa.
- **Fluxo Principal:**
  1. Usuário abre o formulário de nova prova.
  2. Informa nome, concurso, banca, data de realização, tipo de origem (`OFFICIAL_CONTEST`, `OWN_SIMULATED`, `THIRD_PARTY_SIMULATED`, `PAST_EXAM` ou `CUSTOM_EXAM`), descrição e quantidade prevista de questões.
  3. Define modalidade (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `MIXED`) e regras de pontuação (`pointsPerCorrect`, `pointsPerWrong`, `pointsPerBlank`, `annulledPolicy`, `allowNegativeScore`).
  4. Sistema valida e salva a prova com estado `DRAFT` vinculada ao `user_id`.
- **Fluxos Alternativos:** Aplicação de preset de pontuação (`FR-004`); edição posterior de metadados ou regras de uma prova existente com recálculo automático.
- **Exceções:** Campos obrigatórios faltantes; valores numéricos inválidos; erro de rede/banco sem gravação parcial.
- **Pós-condição:** Prova disponível para importação JSON ou cadastro manual de questões.

---

## `UC-02` — Importar Análise de Prova via JSON
- **Requisitos:** `FR-025`, `FR-026`, `FR-027`, `FR-028`, `FR-029`, `FR-030` | **Fluxo:** `UF-B`
- **Ator:** Usuário autenticado.
- **Objetivo:** Carregar em lote questões, respostas, gabaritos e classificações hierárquicas produzidos por IA externa com garantia de integridade.
- **Pré-condições:** Usuário autenticado e JSON formatado conforme contrato padronizado.
- **Fluxo Principal:**
  1. Usuário seleciona prova existente ou cria nova prova no fluxo de importação.
  2. Faz upload de arquivo `.json` ou cola o texto JSON.
  3. Backend valida tamanho (`<= 2 MB`), sintaxe, `schemaVersion`, campos, tipos, unicidade de numeração, consistência de respostas/gabaritos e calcula o resumo preliminar (ignorando pontuações vindas da IA).
  4. Sistema exibe a prévia detalhada: métricas estimadas, alertas de questões pendentes (`PENDING`) ou não classificadas e lista de categorias desconhecidas.
  5. Para cada categoria desconhecida, usuário escolhe mapear para uma categoria existente ou criar a nova categoria/ramo.
  6. Usuário confirma a importação.
  7. Backend persiste tudo em transação ACID única e registra o `import_batch`.
- **Fluxos Alternativos:** Cancelamento na prévia (zero gravação); importação corrigida sobre prova já existente (atualiza por número da questão e marca prova como `CORRECTED`); cópia do Prompt Mestre/taxonomia atual antes da geração externa.
- **Exceções:** JSON malformado; `schemaVersion` não suportada; número de questão duplicado; arquivo acima do limite; reimportação idêntica (alerta de hash duplicado); falha de transação (rollback total).
- **Pós-condição:** Prova atualizada (`ANALYZED`, `INCOMPLETE` ou `CORRECTED`), questões persistidas e dashboard atualizado.

---

## `UC-03` — Consultar Dashboard Geral e Expandir Taxonomia Recursivamente
- **Requisitos:** `FR-031`, `FR-032`, `FR-033`, `FR-034` | **Fluxo:** `UF-C`
- **Ator:** Usuário autenticado.
- **Objetivo:** Analisar desempenho consolidado e aprofundar até o subassunto exato de maior dificuldade.
- **Pré-condições:** Usuário autenticado.
- **Fluxo Principal:**
  1. Usuário acessa `/dashboard`.
  2. Sistema carrega KPIs consolidados, gráfico de evolução temporal e ranking de matérias (piores e melhores).
  3. Usuário expande o painel de uma matéria e navega recursivamente pelos assuntos e subassuntos em qualquer profundidade.
  4. Cada nó exibe total de questões, acertos, erros, em branco, anuladas, aproveitamento (%) e precisão (%) consolidando descendentes sem dupla contagem.
  5. Usuário seleciona um subassunto para inspecionar as questões associadas.
- **Fluxos Alternativos:** Aplicação de filtros globais (`UC-07`); visualização de painel de erros recorrentes (`FR-036`).
- **Exceções:** Ausência de provas (estado vazio com onboarding); denominador zero exibindo `—` (`N/A`); dados parcialmente classificados exibindo seção "Sem classificação"; falha de consulta com opção de retentar.
- **Pós-condição:** Candidato identifica prioridades concretas de revisão.

---

## `UC-04` — Comparar Desempenho entre Provas e Simulados
- **Requisitos:** `FR-034`, `FR-035` | **Fluxo:** `UF-D`
- **Ator:** Usuário autenticado.
- **Objetivo:** Medir melhoria ou regressão entre duas ou mais provas/simulados.
- **Pré-condições:** Pelo menos 2 provas analisadas cadastradas pelo usuário.
- **Fluxo Principal:**
  1. Usuário abre o histórico de provas e seleciona de 2 a 4 provas.
  2. Sistema calcula tabela e gráfico comparativos por visão geral, por matéria e com expansão por assunto.
  3. Sistema apresenta Aproveitamento (%), Precisão (%), variação em pontos percentuais (`p.p.`) com destaque de ganho/queda e Pontuação Líquida contextualizada pela regra de cada prova.
- **Fluxos Alternativos:** Filtrar provas por concurso, banca ou período antes de selecionar; alternar métrica principal da tabela comparativa.
- **Exceções:** Menos de 2 provas selecionadas; matéria presente em apenas uma das provas (exibe `—`, nunca `0%`); provas com regras de pontuação distintas (exibe aviso contextual na nota líquida).
- **Pós-condição:** Evolução comparativa clara entre simulados heterogêneos.

---

## `UC-05` — Editar Controladamente Questão, Gabarito ou Classificação
- **Requisitos:** `FR-012`, `FR-014`, `FR-015`, `FR-017` | **Fluxo:** `UF-E`
- **Ator:** Usuário autenticado.
- **Objetivo:** Retificar gabarito oficial, marcar/desmarcar anulação, corrigir resposta marcada ou reclassificar uma questão mantendo integridade histórica.
- **Pré-condições:** Questão existente pertencente ao usuário.
- **Fluxo Principal:**
  1. Usuário localiza a questão na tela da prova ou pela busca.
  2. Abre edição controlada, modifica o(s) campo(s) desejado(s) e opcionalmente informa justificativa.
  3. Backend valida o novo estado, atualiza a questão, registra evento na trilha de alterações, atualiza estado da prova para `CORRECTED` (quando aplicável) e recalcula indicadores em transação única.
- **Fluxos Alternativos:** Regularizar questão previamente em estado `PENDING` fornecendo resposta ou gabarito faltante; atribuir classificação a questão `UNCLASSIFIED`.
- **Exceções:** Alternativa inexistente na questão; erro de concorrência/banco (rollback).
- **Pós-condição:** Métricas da prova, da taxonomia e do dashboard 100% sincronizadas com a correção.

---

## `UC-06` — Gerenciar Árvore Dinâmica de Taxonomia
- **Requisitos:** `FR-019`, `FR-020`, `FR-021`, `FR-022`, `FR-023`
- **Ator:** Usuário autenticado.
- **Objetivo:** Manter a árvore de matérias, assuntos e subassuntos organizada, sem duplicidades e com profundidade flexível.
- **Pré-condições:** Sessão autenticada ativa.
- **Fluxo Principal:**
  1. Usuário acessa o gerenciamento de Matérias e Assuntos.
  2. Cria nova matéria, assunto ou subassunto em qualquer nível desejado; renomeia nó existente; move nó para outro pai; ou mescla dois nós duplicados em um único nó canônico.
  3. Backend valida ausência de ciclos, unicidade entre irmãos sob o mesmo pai e ownership do `user_id`, atualizando a árvore transacionalmente.
- **Fluxos Alternativos:** Filtrar categorias sem questões associadas (`FR-023`) para limpeza; criar nós homônimos sob ramos distintos (`BR-013`).
- **Exceções:** Tentativa de mover nó para dentro de si mesmo ou de um descendente (bloqueado); tentativa de excluir nó com filhos ou questões sem escolher reatribuição/merge (bloqueado por `BR-014`).
- **Pós-condição:** Árvore íntegra, acíclica e com estatísticas imediatamente refletidas nos caminhos atualizados.

---

## `UC-07` — Executar Busca Avançada e Filtros Combinados
- **Requisitos:** `FR-037`, `FR-038`, `FR-039`
- **Ator:** Usuário autenticado.
- **Objetivo:** Localizar rapidamente provas, categorias ou questões específicas combinando múltiplos critérios.
- **Pré-condições:** Sessão autenticada ativa.
- **Fluxo Principal:**
  1. Usuário informa termo de pesquisa (nome de prova, banca, matéria, assunto, caminho hierárquico ou número da questão) e/ou seleciona filtros (prova, período, concurso, banca, matéria, assunto/subassunto, resultado).
  2. Sistema executa consulta no PostgreSQL respeitando a subárvore completa do assunto filtrado e exibe resultados paginados com caminho hierárquico completo para desambiguação.
- **Fluxos Alternativos:** Limpar filtros ativos em um clique; compartilhar/recarregar visualização mantendo estado dos filtros na URL.
- **Exceções:** Nenhum item encontrado para a combinação escolhida (estado vazio claro); intervalo de datas invertido (`data inicial > data final`) sinalizado na UI.
- **Pós-condição:** Usuário encontra exatamente o subconjunto de provas, categorias ou questões desejado.

---

## `UC-08` — Cadastrar Manualmente Questão e Tratar Pendências
- **Requisitos:** `FR-010`, `FR-011`, `FR-013`, `FR-015`
- **Ator:** Usuário autenticado.
- **Objetivo:** Inserir uma questão manualmente em uma prova cadastrada ou completar dados faltantes de uma questão pendente.
- **Pré-condições:** Prova cadastrada pertencente ao usuário.
- **Fluxo Principal:**
  1. Usuário abre a prova e clica em "Adicionar Questão".
  2. Informa número único, tipo (`MULTIPLE_CHOICE` com conjunto configurável de alternativas ou `TRUE_FALSE`), enunciado, resposta marcada (ou explicitamente em branco), gabarito oficial (ou marca anulada) e classificação taxonômica.
  3. Backend valida unicidade de número, calcula resultado e atualiza indicadores e estado da prova.
- **Fluxos Alternativos:** Salvar questão temporariamente sem classificação (`UNCLASSIFIED`) ou sem gabarito (`PENDING`) com sinalização clara.
- **Exceções:** Número de questão já existente na prova (`BR-011`); alternativa marcada/gabarito fora das opções cadastradas.
- **Pós-condição:** Questão persistida e contabilizada corretamente conforme seu estado.

---

## `UC-09` — Autenticar Usuário e Garantir Isolamento de Dados
- **Requisitos:** `FR-001`, `FR-002`, `FR-003`
- **Ator:** Visitante / Usuário registrado.
- **Objetivo:** Criar conta, autenticar-se, encerrar sessão e garantir que nenhum terceiro acesse dados privados.
- **Pré-condições:** Plataforma acessível via navegador.
- **Fluxo Principal:**
  1. Usuário realiza cadastro ou login com credenciais válidas.
  2. Backend cria sessão segura (`HttpOnly`, `Secure`, `SameSite=Lax`) e libera acesso à área autenticada (`noindex, nofollow`).
  3. Todas as consultas e mutações operam estritamente sobre o `user_id` da sessão.
  4. Ao clicar em "Sair", sessão é invalidada e usuário é redirecionado para a página pública/login.
- **Exceções:** Credenciais inválidas (mensagem genérica sem revelar existência do e-mail); tentativa de acesso direto a `/dashboard` ou `/api/*` sem sessão (redirecionamento para login / `401`); tentativa de acessar ID de prova/questão de outro usuário (`403`/`404`).
- **Pós-condição:** Acesso seguro e estritamente isolado por proprietário.

---

## `UC-10` — Excluir Prova com Segurança
- **Requisitos:** `FR-008`
- **Ator:** Usuário autenticado.
- **Objetivo:** Remover uma prova cadastrada indevidamente sem corromper a taxonomia compartilhada com outras provas.
- **Pré-condições:** Prova existente pertencente ao usuário.
- **Fluxo Principal:**
  1. Usuário solicita exclusão de uma prova no gerenciamento ou detalhe da prova.
  2. Sistema exibe modal de confirmação explícita informando quantas questões serão removidas e que a ação é irreversível.
  3. Após confirmação, backend remove prova, questões e respostas vinculadas em transação ACID, preserva os nós de taxonomia do usuário e recalcula o dashboard.
- **Exceções:** Usuário cancela o modal (nada é excluído); erro de transação (rollback integral).
- **Pós-condição:** Prova removida e indicadores globais imediatamente recalculados.
