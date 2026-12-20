# Requisitos Funcionais — `FUNCTIONAL_REQUIREMENTS.md`

Este documento especifica todos os **40 requisitos funcionais (`FR-001` a `FR-040`)** da plataforma, organizados por módulo, com prioridade MoSCoW, regras de negócio associadas e marco previsto de implementação.

---

## 1. Autenticação, Sessão e Conta (`FR-001` a `FR-004`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-001` | Cadastro e autenticação de usuário | Must Have | `BR-023` | Marco 3 | Permitir criar conta e autenticar-se de forma segura para acessar a área privada da plataforma. |
| `FR-002` | Controle de sessão e logout seguro | Must Have | `BR-023` | Marco 3 | Manter sessão autenticada com expiração controlada, redirecionamento de rotas protegidas quando não autenticado e encerramento explícito de sessão (logout). |
| `FR-003` | Isolamento estrito de dados por proprietário | Must Have | `BR-023` | Marco 3 | Associar provas, questões, respostas, taxonomia, importações e histórico ao `user_id` proprietário, bloqueando leitura ou escrita de dados pertencentes a outro usuário. |
| `FR-004` | Preferências de perfil e presets de pontuação | Should Have | `BR-005`, `BR-023` | Marco 4 | Permitir ao usuário configurar dados básicos de perfil e salvar presets reutilizáveis de regras de pontuação (ex.: *Tradicional +1/0*, *Cebraspe +1/-1*). |

---

## 2. Provas e Simulados (`FR-005` a `FR-009`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-005` | Cadastrar prova ou simulado | Must Have | `BR-005`, `BR-023` | Marco 3 | Permitir cadastrar uma prova informando nome, concurso relacionado (opcional), banca/instituição (opcional), data de realização, descrição opcional, quantidade prevista de questões, tipo de origem (`OFFICIAL_CONTEST`, `OWN_SIMULATED`, `THIRD_PARTY_SIMULATED`, `PAST_EXAM`, `CUSTOM_EXAM`) e modalidade de avaliação (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `MIXED`). |
| `FR-006` | Configurar regras de pontuação da prova | Must Have | `BR-005`, `BR-006` | Marco 3 | Permitir configurar por prova: pontuação por acerto, pontuação por erro (inclusive negativa), pontuação por questão em branco, política de questão anulada (`EXCLUDE_FROM_TOTAL`, `AWARD_ALL`, `CUSTOM_POINTS`) e se a nota líquida aceita valor negativo ou possui piso zero. |
| `FR-007` | Consultar, listar e editar provas e seu estado | Must Have | `BR-020`, `BR-023` | Marco 3 | Permitir listar provas, visualizar detalhes completos, editar metadados e regras de pontuação (com recálculo automático) e acompanhar o estado (`DRAFT`, `INCOMPLETE`, `ANALYZED`, `CORRECTED`). |
| `FR-008` | Excluir prova com confirmação explícita | Must Have | `BR-020`, `BR-023` | Marco 3 | Permitir excluir uma prova após confirmação explícita do usuário, removendo suas questões/respostas vinculadas sem apagar nós de taxonomia reutilizados por outras provas e recalculando imediatamente o dashboard. |
| `FR-009` | Reaplicação / múltiplas tentativas da mesma prova | Could Have | `BR-003`, `BR-020` | Marco 6+ | Permitir registrar novas tentativas independentes sobre uma prova já cadastrada para comparar evolução na mesma prova ao longo do tempo. |

---

## 3. Questões e Respostas (`FR-010` a `FR-014`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-010` | Cadastrar e visualizar questões objetivas | Must Have | `BR-010`, `BR-011` | Marco 3 | Suportar questões de **Múltipla Escolha** (uma alternativa correta, com conjunto configurável de 2+ alternativas — não limitado a 5) e **Certo ou Errado**, com número único na prova, enunciado, alternativas, classificação, informações adicionais e origem dos dados. |
| `FR-011` | Registrar resposta, gabarito e anulação com distinção de estados | Must Have | `BR-001`, `BR-002`, `BR-004` | Marco 3 | Registrar resposta marcada, gabarito oficial e sinalizador de anulação, distinguindo explicitamente **resposta marcada**, **explicitamente em branco (`BLANK`)**, **dado ausente (`MISSING`)** e **anulada (`ANNULLED`)**. |
| `FR-012` | Edição controlada de questão com recálculo automático | Must Have | `BR-003`, `BR-020` | Marco 4 | Permitir editar resposta marcada, gabarito oficial, situação de anulação, pontuação individual de anulada, classificação taxonômica ou enunciado/notas, disparando recálculo imediato da prova, da taxonomia e do dashboard. |
| `FR-013` | Sinalização de questões pendentes, inconsistentes ou para revisão | Must Have | `BR-002`, `BR-004`, `BR-016` | Marco 3 | Marcar automaticamente questões com informações obrigatórias ausentes/inconsistentes como `PENDING` e exibir indicador visual `needsReview` quando sinalizado pela importação ou pelo usuário. |
| `FR-014` | Histórico auditável de alterações relevantes | Should Have | `BR-020` | Marco 4 | Registrar trilha de auditoria (data/hora, campo alterado, valor anterior, novo valor e motivo opcional) para modificações em gabarito, resposta, anulação, regra de pontuação e reclassificação de questões. |

---

## 4. Motor de Avaliação (`FR-015` a `FR-018`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-015` | Classificação determinística das questões no backend | Must Have | `BR-001`–`BR-004` | Marco 3 | Classificar cada questão exclusivamente no backend em `ANNULLED`, `PENDING`, `BLANK`, `CORRECT` ou `WRONG`, ignorando qualquer resultado ou pontuação pré-calculada eventualmente vinda da IA externa. |
| `FR-016` | Aplicação da política de questões anuladas | Must Have | `BR-001`, `BR-006` | Marco 3 | Aplicar a política configurada na prova para questões anuladas (`EXCLUDE_FROM_TOTAL` como padrão, `AWARD_ALL` ou `CUSTOM_POINTS`), garantindo que nunca sejam contadas como erro ou em branco. |
| `FR-017` | Cálculo oficial dos 11 indicadores matemáticos | Must Have | `BR-007`, `BR-008`, `BR-009` | Marco 3 | Calcular no backend: Total de questões, Questões válidas, Acertos, Erros, Em branco, Anuladas, Pontuação bruta, Pontuação líquida, Aproveitamento geral (%), Precisão nas respondidas (%) e Taxa de resposta (%), com tratamento seguro de denominador zero (`null` / `N/A`). |
| `FR-018` | Pesos distintos por matéria ou questão | Should Have | `BR-005`, `BR-007` | Marco 4 | Permitir atribuir peso numérico positivo por matéria da prova ou individualmente por questão, refletindo o peso na pontuação bruta, pontuação líquida e pontuação máxima. |

---

## 5. Taxonomia de Conhecimentos (`FR-019` a `FR-024`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-019` | Gerenciar matérias e hierarquia dinâmica ilimitada | Must Have | `BR-012` | Marco 3 | Permitir criar matérias, assuntos, subassuntos e novas ramificações em qualquer profundidade sem limite fixo de níveis e sem exigir profundidade uniforme entre matérias. |
| `FR-020` | Identificadores estáveis e suporte a nós homônimos | Must Have | `BR-013` | Marco 3 | Atribuir ID único imutável a cada categoria e permitir nomes iguais em caminhos distintos (ex.: *"Concessão"* em *Direito Previdenciário* e em *Direito Administrativo*) com estatísticas independentes e caminho completo identificável. |
| `FR-021` | Classificação principal da questão sem contagem dupla | Must Have | `BR-015`, `BR-016` | Marco 3 | Vincular cada questão classificada a uma matéria, caminho hierárquico completo e categoria final principal, garantindo que cada questão conte exatamente uma vez em cada nível ancestral. |
| `FR-022` | Renomear, mover e mesclar categorias com integridade | Must Have | `BR-013`, `BR-014` | Marco 4 | Permitir editar nomes, mover nós/subárvores para outro pai (bloqueando ciclos), mesclar categorias duplicadas transferindo questões/filhos e impedir exclusão silenciosa de nós com descendentes ou questões. |
| `FR-023` | Identificar categorias vazias e questões sem classificação | Should Have | `BR-016` | Marco 4 | Exibir listagem/filtro de categorias sem questões associadas e painel dedicado de questões não classificadas (`UNCLASSIFIED`) para facilitar organização e revisão. |
| `FR-024` | Classificações secundárias multi-assunto | Could Have | `BR-015` | Marco 6+ | Permitir associar categorias secundárias adicionais a questões interdisciplinares preservando deduplicação por `question_id` em roll-ups ancestrais. |

---

## 6. Importação JSON (`FR-025` a `FR-030`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-025` | Entrada de dados JSON por arquivo ou colagem | Must Have | `BR-024` | Marco 4 | Permitir iniciar importação enviando arquivo `.json` (upload/drag-and-drop) ou colando diretamente o conteúdo JSON em editor de texto, vinculando a uma prova existente ou criando uma nova prova no fluxo. |
| `FR-026` | Validação completa do JSON no backend | Must Have | `BR-002`, `BR-003`, `BR-011`, `BR-018` | Marco 4 | Validar no backend: sintaxe JSON, tamanho máximo, versão do contrato (`schemaVersion`), campos obrigatórios, tipos de dados, unicidade de numeração, consistência de alternativas/respostas/gabaritos e sinalização de dados insuficientes ou questões não classificadas. |
| `FR-027` | Prévia interativa e resolução de categorias desconhecidas | Must Have | `BR-017` | Marco 4 | Apresentar prévia estruturada antes da gravação contendo resumo calculado, inconsistências por questão e lista de categorias desconhecidas — permitindo ao usuário selecionar uma categoria existente ou autorizar a criação da nova categoria, nunca associando silenciosamente. |
| `FR-028` | Correção de inconsistências ou cancelamento na prévia | Must Have | `BR-018` | Marco 4 | Permitir corrigir inconsistências identificadas na prévia (ou reenviar o JSON ajustado) e cancelar a operação a qualquer momento sem deixar dados residuais no banco. |
| `FR-029` | Persistência transacional, detecção de duplicidade e rastreabilidade | Must Have | `BR-018`, `BR-019` | Marco 4 | Salvar toda a importação em transação atômica única (tudo ou nada), detectar reimportação repetida ou conflito com prova já existente (exigindo escolha explícita entre cancelar ou aplicar como importação corrigida) e gravar registro de lote (`import_batch`) com origem e resumo. |
| `FR-030` | Acesso ao Prompt Mestre e exportação da taxonomia atual | Should Have | `BR-017`, `BR-024` | Marco 4 | Disponibilizar na tela de importação o modelo de Prompt Mestre copiável e uma exportação textual/JSON da árvore atual de matérias e assuntos do usuário para melhorar a consistência da classificação pela IA externa. |

---

## 7. Dashboard, Histórico e Comparação (`FR-031` a `FR-036`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-031` | Dashboard geral com indicadores consolidados | Must Have | `BR-007`–`BR-009`, `BR-016` | Marco 5 | Apresentar total de provas cadastradas, total de questões analisadas, acertos, erros, em branco, anuladas, aproveitamento geral, precisão nas respondidas, taxa de resposta, pontuação líquida (quando aplicável ao escopo filtrado), matérias com maior dificuldade e matérias com melhor aproveitamento. |
| `FR-032` | Painéis expansíveis por matéria e navegação hierárquica recursiva | Must Have | `BR-012`, `BR-015`, `BR-016` | Marco 5 | Exibir um painel expansível por matéria mostrando total de questões, acertos, erros, em branco, anuladas e aproveitamento, permitindo expansão recursiva por assuntos e subassuntos em profundidade ilimitada com consolidação bottom-up sem contagem dupla. |
| `FR-033` | Gráfico de evolução temporal entre provas | Must Have | `BR-007`, `BR-021` | Marco 5 | Apresentar série temporal ordenada pela data de realização das provas exibindo evolução do aproveitamento geral (%), precisão (%) e pontuação contextualizada, reagindo aos filtros ativos. |
| `FR-034` | Histórico de provas e cobertura de estados de interface | Must Have | `BR-016` | Marco 5 | Listar o histórico de provas com acesso rápido ao detalhamento individual e exibir estados claros para: carregamento, ausência de provas, ausência de questões, ausência de classificações, filtros sem resultados, erro de consulta, importação pendente e dados parcialmente classificados. |
| `FR-035` | Comparação de desempenho entre provas/simulados | Must Have | `BR-009`, `BR-021` | Marco 5 | Permitir selecionar 2 ou mais provas para comparar desempenho geral, por matéria e por assunto, apresentando percentuais comparáveis, variação em pontos percentuais (`p.p.`), indicação visual de melhoria/regressão e pontuação líquida contextualizada. |
| `FR-036` | Detecção de erros recorrentes e prioridades de revisão | Should Have | `BR-015`, `BR-016` | Marco 5 | Identificar assuntos e subassuntos com erros recorrentes em múltiplas provas e ranquear prioridades de revisão combinando volume de erros, taxa de erro e incidência de questões. |

---

## 8. Busca e Filtragem Avançada (`FR-037` a `FR-040`)

| ID | Título | Prioridade | Regras | Marco | Descrição Funcional |
| --- | --- | --- | --- | --- | --- |
| `FR-037` | Filtros combinados no dashboard, histórico e questões | Must Have | `BR-022` | Marco 5 | Permitir filtrar por prova individual ou todas as provas, período (data inicial/final), concurso, banca, matéria, assunto, subassunto e resultado da questão (`Correta`, `Incorreta`, `Em branco`, `Anulada`, `Pendente`), mantendo consistência entre filtros encadeados. |
| `FR-038` | Pesquisa textual de provas, taxonomia e questões | Must Have | `BR-022` | Marco 5 | Permitir pesquisar por nome de prova, banca, matéria, assunto, caminho hierárquico e número da questão usando consulta otimizada no PostgreSQL. |
| `FR-039` | Pesquisa e filtragem hierárquica com caminho completo e descendentes | Must Have | `BR-012`, `BR-013`, `BR-015` | Marco 5 | Ao pesquisar ou filtrar por uma categoria (ex.: `"Salário-família"`), exibir o caminho hierárquico completo para desambiguação e incluir automaticamente as questões associadas à categoria e a todos os seus descendentes. |
| `FR-040` | Exportação de relatórios analíticos | Could Have | `BR-007`, `BR-023` | Marco 6+ | Permitir exportar dados do usuário (backup JSON/CSV de provas e resumo analítico por matéria/assunto em formato imprimível). |
