# Product Requirements Document — `PRD.md`

## 1. Introdução e Contexto

Este PRD consolida a especificação funcional completa da plataforma web de análise de provas e simulados de concursos públicos. Ele conecta a visão estratégica ([PRODUCT_VISION.md](./PRODUCT_VISION.md)) aos requisitos granulares ([FUNCTIONAL_REQUIREMENTS.md](./FUNCTIONAL_REQUIREMENTS.md), [NON_FUNCTIONAL_REQUIREMENTS.md](./NON_FUNCTIONAL_REQUIREMENTS.md)), regras de negócio ([BUSINESS_RULES.md](./BUSINESS_RULES.md)) e critérios de aceite ([ACCEPTANCE_CRITERIA.md](./ACCEPTANCE_CRITERIA.md)).

### Alinhamento com o Marco 0 (Auditoria)
- O repositório encontra-se em estado greenfield (sem código pré-existente), conforme [docs/audit/REPOSITORY_AUDIT.md](../audit/REPOSITORY_AUDIT.md).
- Não existem funcionalidades herdadas ou questões discursivas implementadas a preservar; portanto, o escopo inicia limpo sobre **múltipla escolha** e **certo ou errado**.
- A arquitetura alvo prevista (Vercel + Neon PostgreSQL) suporta todos os requisitos funcionais deste PRD sem comprometer integridade relacional, consultas recursivas ou busca textual em português.

---

## 2. Arquitetura Funcional por Módulos

### 2.1. Módulo de Autenticação e Conta
Garante acesso privado e isolamento total dos dados do candidato (`FR-001` a `FR-004`):
- Cadastro de conta e login seguro com proteção de sessão.
- Todas as rotas internas de aplicação exigem usuário autenticado e retornam diretivas anti-indexação (`noindex, nofollow`).
- Todo recurso (prova, questão, resposta, matéria, categoria, lote de importação e histórico) pertence exclusivamente ao `user_id` autenticado.

### 2.2. Módulo de Provas e Simulados
Centraliza o cadastro e o ciclo de vida das avaliações realizadas (`FR-005` a `FR-009`):

**Campos da Prova:**
- `name` (obrigatório): Nome da prova/simulado (ex.: *"Simulado INSS 04 — Pós-Edital"*).
- `contestName` (opcional): Concurso relacionado (ex.: *"INSS — Técnico do Seguro Social"*).
- `board` (opcional): Instituição organizadora/banca (ex.: *"Cebraspe"*, *"FGV"*, *"FCC"*).
- `takenAt` (obrigatório): Data de realização da prova.
- `description` (opcional): Observações livres do candidato.
- `expectedQuestionCount` (opcional): Quantidade prevista de questões (permite identificar provas incompletas).
- `originType` (obrigatório): Classificação da origem da avaliação:
  - `OFFICIAL_CONTEST` (Concurso oficial)
  - `OWN_SIMULATED` (Simulado próprio)
  - `THIRD_PARTY_SIMULATED` (Simulado de terceiros)
  - `PAST_EXAM` (Prova anterior resolvida em treino)
  - `CUSTOM_EXAM` (Prova personalizada / caderno de revisão)
- `evaluationMode` (obrigatório): Modalidade predominante (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `MIXED`).
- `scoringRule` (obrigatório): Configuração explícita de pontuação (acerto, erro, branco, política de anulada, uso de pesos).
- `status` (derivado/gerenciado): Estado do ciclo de vida da prova:
  - `DRAFT` (Cadastrada, ainda sem questões importadas/analisadas)
  - `INCOMPLETE` (Possui questões, mas abaixo de `expectedQuestionCount` ou com questões `PENDING`/inconsistentes)
  - `ANALYZED` (Todas as questões válidas/anuladas com dados consistentes)
  - `CORRECTED` (Prova já analisada que sofreu retificação posterior de gabarito, resposta, anulação ou importação corrigida)
- `createdAt` / `updatedAt`: Metadados automáticos de cadastro e atualização.

### 2.3. Módulo de Questões e Respostas
Representa cada item avaliado com precisão suficiente para auditoria e revisão (`FR-010` a `FR-014`):

**Campos da Questão:**
- `questionNumber` (obrigatório): Número único da questão na prova (`1`, `2`, ..., `120`).
- `questionType` (obrigatório): `MULTIPLE_CHOICE` (uma única alternativa correta) ou `TRUE_FALSE` (Certo/Errado). *Questões discursivas ficam explicitamente fora do MVP.*
- `statement` (opcional na importação mínima, recomendado): Enunciado da questão.
- `options` (obrigatório em `MULTIPLE_CHOICE` quando fornecido; conjunto configurável de 2 ou mais alternativas — ex.: `A`–`D`, `A`–`E` ou outras chaves, nunca fixo em 5).
- `selectedAnswer`: Resposta marcada pelo candidato — diferenciando explicitamente **valor escolhido**, **explicitamente em branco (`BLANK`)** e **dado ausente/não informado (`MISSING`)**.
- `officialAnswer`: Gabarito oficial (pode ser ausente apenas quando a questão estiver marcada como `isAnnulled = true` ou em estado `PENDING`).
- `isAnnulled`: Booleano indicando anulação pela banca ou configuração da prova.
- `annulledCustomPoints` (opcional): Pontuação individual caso a prova utilize política customizada para anuladas.
- `weight` (padrão `1.0`): Peso individual da questão (para suporte a provas com blocos de pesos distintos).
- `subjectId` + `taxonomyNodeId`: Classificação principal (Matéria + nó final do caminho hierárquico), com suporte a estado explícito `UNCLASSIFIED` quando não classificada.
- `additionalInfo` (opcional): Comentário/justificativa da análise, observações do candidato, tags de erro.
- `needsReview`: Sinalizador explícito indicando incerteza da IA externa ou necessidade de revisão manual.
- `dataSource`: Origem do registro (`JSON_IMPORT`, `MANUAL_ENTRY`, `MANUAL_EDIT`), vinculada ao `importBatchId` quando importada.

### 2.4. Motor de Avaliação (Assessment Engine)
Executa integralmente no backend (`FR-015` a `FR-018`, `BR-001` a `BR-009`):
- Classifica cada questão deterministicamente em `CORRECT`, `WRONG`, `BLANK`, `ANNULLED` ou `PENDING`.
- Aplica regras de pontuação configuráveis por prova (tradicional `+1/0/0`, penalização `+1/-1/0`, pesos diferenciados e 3 políticas de questão anulada).
- Calcula os **11 indicadores oficiais** (Total de questões, Questões válidas, Acertos, Erros, Em branco, Anuladas, Pontuação bruta, Pontuação líquida, Aproveitamento geral, Precisão nas respondidas e Taxa de resposta), tratando rigorosamente denominadores iguais a zero.
- Recalcula automaticamente métricas da prova, da taxonomia e do dashboard após qualquer edição controlada.

### 2.5. Taxonomia de Conhecimentos (Profundidade Variável)
Modela o conteúdo programático em árvore dinâmica sem limite fixo de profundidade (`FR-019` a `FR-024`, `BR-012` a `BR-017`):
- Cada ramo pode ter 1, 2, 5 ou 10+ níveis independentemente dos demais ramos (sem simetria forçada).
- Toda categoria possui identificador imutável (UUID), permitindo nós homônimos em caminhos diferentes (ex.: `Direito Previdenciário > Benefícios > Concessão` vs `Direito Administrativo > Atos Administrativos > Concessão`) sem conflito.
- Operações completas: criar matéria/assunto/ramificação, renomear, mover (com bloqueio de ciclos), mesclar categorias duplicadas, pesquisar e listar categorias sem questões associadas.
- No MVP, cada questão recebe uma **classificação principal** (com modelo extensível para classificações secundárias futuras sem quebra de schema), garantindo roll-up bottom-up sem contagem dupla.

### 2.6. Fluxo de Importação JSON (Sem API de IA no MVP)
Principal porta de entrada de dados no MVP (`FR-025` a `FR-030`, `BR-017` a `BR-019`, `BR-024`):
- O usuário realiza a análise da prova externamente (ChatGPT, Gemini ou outra IA) usando um Prompt Mestre futuro aderente ao contrato JSON padronizado.
- A plataforma aceita **upload de arquivo `.json`** ou **colagem direta de texto JSON**.
- **Validação em camadas no backend:** sintaxe JSON → `schemaVersion` → estrutura e tipos → numeração/duplicidades → consistência de alternativas/gabaritos/respostas → resolução de categorias desconhecidas.
- **Prévia obrigatória antes de salvar:** exibe resumo numérico preliminar, lista inconsistências/pendências para correção, destaca categorias desconhecidas permitindo **mapear para categoria existente** ou **criar nova categoria**, e alerta sobre eventual importação repetida ou atualização de prova existente.
- **Persistência atômica:** grava toda a importação em transação única ACID com registro de lote (`import_batches`); em caso de erro ou cancelamento, nada é gravado parcialmente.

#### Especificação Conceitual do Contrato JSON (Referência para Marco de Importação)
O contrato definitivo (JSON Schema + Zod) será implementado no marco específico, devendo contemplar conceitualmente:
- `schemaVersion`: Versão semântica do contrato (ex.: `"1.0"`).
- `exam`: Metadados da prova (`name`, `contestName`, `board`, `takenAt`, `originType`, `evaluationMode`, `expectedQuestionCount`, `scoringRule` opcional).
- `questions[]`: Lista de questões contendo:
  - `number` (inteiro positivo único), `type` (`MULTIPLE_CHOICE` | `TRUE_FALSE`), `statement` (opcional), `options` (opcional/configurável).
  - `answerState` (`ANSWERED` | `BLANK` | `MISSING`) + `selectedAnswer` (obrigatório quando `ANSWERED`, proibido quando `BLANK`).
  - `officialAnswer` (obrigatório exceto quando `isAnnulled: true` ou `dataStatus: "INSUFFICIENT"`).
  - `isAnnulled` (booleano).
  - `classification`: `{ subject: string, path: string[] }` (caminho hierárquico de tamanho dinâmico `>= 0`; evita campos rígidos como `topic`/`subtopic`).
  - `needsReview` (booleano), `reviewReason` (opcional), `insufficientData` (booleano), `comment` / `notes` (opcional).

### 2.7. Dashboard Analítico e Navegação Hierárquica
Transforma os dados consolidados em diagnóstico visual imediato (`FR-031` a `FR-034`):
- **Dashboard Geral:** Cards de KPIs (total de provas, total de questões analisadas, acertos, erros, em branco, anuladas, aproveitamento geral, precisão nas respondidas, taxa de resposta e pontuação líquida quando aplicável), gráfico de evolução temporal entre provas, ranking das matérias com maior dificuldade e matérias com melhor aproveitamento.
- **Painéis Expansíveis por Matéria:** Cada matéria abre recursivamente seus assuntos e subassuntos em qualquer profundidade, exibindo total de questões, acertos, erros, em branco, anuladas, aproveitamento (%) e precisão (%), com roll-up deduplicado.
- **Estados explícitos de UI:** Carregamento (skeletons), ausência de provas (onboarding direcionando para cadastro/importação), prova sem questões, questões sem classificação, filtros sem resultado, erro de consulta com opção de tentar novamente, importação pendente e banner de dados parcialmente classificados.

### 2.8. Histórico, Comparação e Alterações Históricas
Permite acompanhar progresso e detectar regressões (`FR-034` a `FR-036`, `BR-020` a `BR-021`):
- Histórico ordenável e filtrável de todas as provas cadastradas.
- **Comparador de Provas:** Seleciona 2 a 4 provas/simulados para comparar lado a lado desempenho geral, por matéria e por assunto. Como provas podem ter quantidades de questões e regras de pontuação distintas, prioriza **aproveitamento (%)**, **precisão (%)** e **variação em pontos percentuais (`p.p.`)**, exibindo a **pontuação líquida** contextualizada com a nota máxima de cada prova.
- **Rastreabilidade de correções:** Alterações posteriores de gabarito, resposta ou anulação recalculam automaticamente os indicadores afetados e registram evento auditável (valor anterior, novo valor, data/hora e motivo opcional), preservando a confiabilidade do histórico.

### 2.9. Busca e Filtragem Avançada
Garante recuperação ágil de conteúdos e questões (`FR-037` a `FR-039`, `BR-022`):
- **Filtros combinados consistentes:** Prova específica ou todas as provas, período (`data inicial` / `data final`), concurso, banca, matéria, assunto/subassunto (em qualquer nível da árvore, incluindo automaticamente todos os descendentes) e resultado da questão (`Correta`, `Incorreta`, `Em branco`, `Anulada`, `Pendente`).
- **Pesquisa unificada:** Busca por nome de prova, banca, matéria, assunto, caminho hierárquico completo e número da questão — executada diretamente no PostgreSQL (Full-Text Search em português + `pg_trgm`), sem necessidade de motor de busca externo no MVP.
- Ao pesquisar um subassunto como `"Salário-família"`, o resultado exibe seu caminho completo (`Direito Previdenciário > Benefícios > Benefícios em espécie > Salário-família`) e permite acessar imediatamente suas métricas e questões associadas.

---

## 3. Requisitos Transversais (Resumo)

- **Segurança & Privacidade:** Autenticação obrigatória, isolamento multi-tenant (`user_id`), limites de payload JSON, sanitização anti-XSS, `noindex` nas rotas internas e proteção de credenciais ([NON_FUNCTIONAL_REQUIREMENTS.md](./NON_FUNCTIONAL_REQUIREMENTS.md)).
- **Responsividade & Acessibilidade:** Experiência completa em Desktop (`1440px`), Tablet (`768px`) e Mobile (`390px`), aderente a WCAG 2.2 Nível AA, com navegação por teclado e alternativas textuais em gráficos.
- **Performance & Confiabilidade:** Consultas agregadas sem N+1, bulk inserts transacionais na importação, paginação em listas de questões/provas e garantia ACID.
