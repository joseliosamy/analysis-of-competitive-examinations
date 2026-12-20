# Regras de Negócio e Especificação do Motor de Avaliação — `BUSINESS_RULES.md`

Este documento formaliza todas as **24 regras de negócio (`BR-001` a `BR-024`)**, a especificação matemática sem ambiguidades do **Motor de Avaliação (Assessment Engine)** e os **8 testes conceituais oficiais (`TC-MATH-01` a `TC-MATH-08`)** que servirão de oráculo para os testes automatizados.

---

## 1. Regras de Avaliação, Respostas e Pontuação (`BR-001` a `BR-011`)

### `BR-001` — Distinção Absoluta entre Questão em Branco e Questão Anulada
- **Em branco (`BLANK`):** questão válida para a qual o candidato explicitamente não marcou resposta. Permanece no denominador de **Questões Válidas** e reduz o **Aproveitamento Geral**.
- **Anulada (`ANNULLED`):** questão invalidada pela banca ou marcada como anulada na prova. **Nunca** é contabilizada como erro nem como questão em branco.

### `BR-002` — Campo Ausente no JSON Não é Questão em Branco
- A ausência da informação de resposta marcada (ex.: `answerState: "MISSING"` ou ausência do campo na entrada) **não pode** ser interpretada automaticamente como `BLANK`.
- Da mesma forma, ausência de `officialAnswer` em uma questão não anulada caracteriza dado insuficiente.
- Em ambos os casos, a questão recebe status **`PENDING`** (inconsistente/pendente) e exige revisão do usuário.

### `BR-003` — Cálculo Exclusivo no Backend
- A classificação de cada questão (`CORRECT`, `WRONG`, `BLANK`, `ANNULLED`, `PENDING`), todas as contagens, percentuais e pontuações são calculados **exclusivamente pelo backend** a partir de `selectedAnswer`, `officialAnswer`, `isAnnulled` e `scoringRule`.
- Eventuais campos de resultado ou pontuação enviados no JSON gerado pela IA externa devem ser **ignorados** no cálculo oficial (ou usados apenas para alertar divergência na prévia).

### `BR-004` — Ordem Determinística de Classificação de uma Questão
Para cada questão $q$ de uma prova, o Motor de Avaliação aplica estritamente a seguinte precedência:

1. Se `q.isAnnulled === true` → **`ANNULLED`**.
2. Senão, se `q.officialAnswer` está ausente/vazio **OU** `q.answerState === "MISSING"` **OU** (`q.answerState === "ANSWERED"` e `q.selectedAnswer` está ausente ou não pertence às opções válidas da questão) → **`PENDING`**.
3. Senão, se `q.answerState === "BLANK"` → **`BLANK`**.
4. Senão, se `normalize(q.selectedAnswer) === normalize(q.officialAnswer)` → **`CORRECT`**.
5. Senão → **`WRONG`**.

> *Nota sobre `TRUE_FALSE` (Certo/Errado):* Os valores aceitos são normalizados internamente para o par canônico `TRUE` (Certo / `C`) e `FALSE` (Errado / `E`).

### `BR-005` — Regras de Pontuação Configuráveis por Prova
Cada prova possui sua própria configuração `scoringRule` (não herdada rigidamente do nome do concurso ou banca):
- `pointsPerCorrect` ($p_c \in \mathbb{R}_{\ge 0}$, padrão `1.0`)
- `pointsPerWrong` ($p_w \in \mathbb{R}$, padrão `0.0`; negativo para provas com penalização, ex.: `-1.0` no modelo Cebraspe)
- `pointsPerBlank` ($p_b \in \mathbb{R}$, padrão `0.0`)
- `annulledPolicy` $\in \{\text{EXCLUDE\_FROM\_TOTAL}, \text{AWARD\_ALL}, \text{CUSTOM\_POINTS}\}$ (padrão: `EXCLUDE_FROM_TOTAL`)
- `allowNegativeScore` (booleano; padrão `true` para refletir fielmente a nota líquida aritmética, com opção `false` para aplicar piso `0.0` conforme edital)
- Peso individual da questão $w_q > 0$ (padrão `1.0`).

### `BR-006` — Políticas de Tratamento de Questões Anuladas
O sistema suporta três políticas explícitas por prova:

1. **`EXCLUDE_FROM_TOTAL` (Padrão Recomendado):**
   - A questão anulada é excluída do conjunto de **Questões Válidas** (não entra no denominador de Aproveitamento Geral nem de Taxa de Resposta).
   - Contribui com `0` pontos para a pontuação bruta/líquida e não soma na pontuação máxima possível.
   - **Justificativa do padrão:** Como o objetivo central da plataforma é o **diagnóstico de aprendizagem**, excluir anuladas do denominador evita inflar artificialmente o aproveitamento percentual com questões que não mediram o conhecimento do candidato.
2. **`AWARD_ALL` (Atribuir pontuação a todos os candidatos):**
   - A questão anulada **continua fora das Questões Válidas** para cálculo pedagógico de Aproveitamento Geral (evitando distorção de aprendizado), mas **concede integralmente** $+p_c \cdot w_q$ pontos na Pontuação Bruta, Pontuação Líquida e Pontuação Máxima da prova, reproduzindo fielmente o boletim oficial da maioria dos editais brasileiros.
3. **`CUSTOM_POINTS` (Pontuação configurada individualmente):**
   - A questão anulada permanece fora das Questões Válidas, mas soma o valor configurado individualmente `q.annulledCustomPoints` (padrão `0.0` se não informado) na pontuação obtida e na pontuação máxima de referência.

### `BR-007` — Definições Matemáticas dos 11 Indicadores Oficiais
Seja $Q$ o conjunto de todas as questões cadastradas no escopo avaliado (uma prova, uma matéria, um assunto ou um recorte filtrado):

- $N_{\text{total}} = |Q|$ (**Total de questões**)
- $N_c = |\{q \in Q : \text{status}(q) = \text{CORRECT}\}|$ (**Acertos**)
- $N_w = |\{q \in Q : \text{status}(q) = \text{WRONG}\}|$ (**Erros**)
- $N_b = |\{q \in Q : \text{status}(q) = \text{BLANK}\}|$ (**Questões em branco**)
- $N_a = |\{q \in Q : \text{status}(q) = \text{ANNULLED}\}|$ (**Questões anuladas**)
- $N_p = |\{q \in Q : \text{status}(q) = \text{PENDING}\}|$ (**Questões pendentes/inconsistentes** — exibidas separadamente como alerta)
- **Questões válidas ($N_v$):**
  $$N_v = N_c + N_w + N_b$$
  *(Equivale a $N_{\text{total}} - N_a - N_p$. Questões em branco permanecem em $N_v$; anuladas e pendentes não entram em $N_v$.)*
- **Questões respondidas ($N_r$):**
  $$N_r = N_c + N_w$$
- **Pontuação atribuída a anuladas ($P_a$):**
  - `EXCLUDE_FROM_TOTAL`: $P_a = 0$
  - `AWARD_ALL`: $P_a = \sum_{q \in Q_a} (p_c \cdot w_q)$
  - `CUSTOM_POINTS`: $P_a = \sum_{q \in Q_a} \text{annulledCustomPoints}(q)$
- **Pontuação Bruta ($P_{\text{bruta}}$):** soma dos ganhos antes de penalizações por erro:
  $$P_{\text{bruta}} = \sum_{q \in Q_c} (p_c \cdot w_q) + \sum_{q \in Q_b} \max(0, p_b \cdot w_q) + \max(0, P_a)$$
- **Pontuação Líquida ($P_{\text{liq}}$):**
  $$P_{\text{liq\_raw}} = \sum_{q \in Q_c} (p_c \cdot w_q) + \sum_{q \in Q_w} (p_w \cdot w_q) + \sum_{q \in Q_b} (p_b \cdot w_q) + P_a$$
  $$P_{\text{liq}} = \begin{cases} P_{\text{liq\_raw}}, & \text{se } \text{allowNegativeScore} = \text{true} \\ \max(0, P_{\text{liq\_raw}}), & \text{se } \text{allowNegativeScore} = \text{false} \end{cases}$$
- **Aproveitamento Geral ($A$):**
  $$A = \frac{N_c}{N_v} \times 100 \quad (\text{para } N_v > 0)$$
- **Precisão nas Questões Respondidas ($Pr$):**
  $$Pr = \frac{N_c}{N_c + N_w} \times 100 \quad (\text{para } N_c + N_w > 0)$$
- **Taxa de Resposta ($Tr$):**
  $$Tr = \frac{N_c + N_w}{N_v} \times 100 \quad (\text{para } N_v > 0)$$

> *Arredondamento:* Internamente os cálculos utilizam precisão decimal completa (ou ponto flutuante arredondado apenas na exibição); na interface, percentuais e pontuações são exibidos com até **2 casas decimais** (ex.: `66,67%`, `7,50 pts`).

### `BR-008` — Tratamento de Denominadores Iguais a Zero
- Se $N_v = 0$, então **Aproveitamento Geral** = `null` e **Taxa de Resposta** = `null`.
- Se $N_c + N_w = 0$, então **Precisão nas Questões Respondidas** = `null`.
- Na interface, valores `null` devem ser renderizados explicitamente como **`—` (N/A)** com tooltip explicativo (ex.: *"Nenhuma questão respondida"* ou *"Nenhuma questão válida"*). É estritamente proibido exibir `NaN`, `Infinity` ou `0%` quando o denominador é zero.

### `BR-009` — Separação entre Aproveitamento Percentual e Pontuação Líquida
- A interface nunca deve rotular a **Pontuação Líquida** como "Aproveitamento" nem somar pontuações líquidas de provas com regras incompatíveis sem contexto.
- Quando o dashboard agrega múltiplas provas com regras de pontuação heterogêneas, os indicadores primários consolidados são percentuais (**Aproveitamento Geral**, **Precisão**, **Taxa de Resposta**); a **Pontuação Líquida** é exibida destacadamente na prova individual ou quando o filtro seleciona provas com a mesma escala/regra.

### `BR-010` — Alternativas Configuráveis em Múltipla Escolha
- Questões do tipo `MULTIPLE_CHOICE` devem suportar um conjunto dinâmico de $k \ge 2$ alternativas (ex.: `A`–`D`, `A`–`E` ou outros rótulos), com exatamente uma alternativa correta definida em `officialAnswer`.
- Questões discursivas não são aceitas no MVP.

### `BR-011` — Unicidade da Numeração por Prova
- Dentro de uma mesma prova (`exam_id`), não podem existir duas questões com o mesmo `questionNumber`.

---

## 2. Regras de Taxonomia e Classificação (`BR-012` a `BR-017`)

### `BR-012` — Profundidade Dinâmica e Assimétrica
- Não existe limite fixo de 2 ou 3 níveis para a árvore de assuntos. Diferentes matérias e ramos podem possuir profundidades completamente distintas (ex.: 1 nível em *Atualidades* e 6 níveis em *Direito Previdenciário*).
- Para proteção anti-abuso na ingestão, adota-se um teto técnico de segurança de 20 níveis por caminho (`NFR-007`), invisível ao uso legítimo.

### `BR-013` — Identificadores Estáveis e Independência de Nós Homônimos
- Toda matéria e toda categoria possui um identificador único imutável (`UUID`).
- Duas categorias com o mesmo nome em caminhos diferentes (ex.: `Direito Previdenciário > Benefícios > Concessão` e `Direito Administrativo > Atos Administrativos > Concessão`) são registros distintos com IDs e estatísticas totalmente independentes.
- A unicidade de nome normalizado (case-insensitive e sem diferenças acidentais de espaçamento) aplica-se apenas entre **nós irmãos sob o mesmo pai** (`user_id + subject_id + parent_id + normalized_name`).

### `BR-014` — Integridade Estrutural da Árvore (Anti-Ciclo e Anti-Exclusão Silenciosa)
- Um nó nunca pode ser pai de si mesmo nem ser movido para dentro de um de seus próprios descendentes (prevenção de ciclos).
- Um nó que possua subnós filhos ou questões associadas não pode ser excluído silenciosamente em cascata; o usuário deve escolher entre **mover**, **mesclar (merge)** ou **reatribuir** antes da remoção.

### `BR-015` — Roll-up Bottom-Up Sem Contagem Dupla
- As estatísticas de qualquer matéria ou categoria intermediária consolidam todas as questões associadas diretamente a ela **e** a todos os seus descendentes em qualquer profundidade.
- Cada questão entra **no máximo uma vez** nos totais de um nó ancestral (`COUNT(DISTINCT question_id)`), garantindo consistência tanto no MVP (classificação principal única) quanto na futura expansão para classificações secundárias.

### `BR-016` — Isolamento de Questões Não Classificadas e Pendentes
- Questões sem classificação taxonômica não podem ser atribuídas silenciosamente a nenhum assunto específico; são agrupadas em uma entrada explícita **"Sem classificação"** dentro da prova/matéria ou no painel global, com alerta visual para revisão.
- Questões em estado `PENDING` são sinalizadas como pendências e excluídas de $N_v$ até serem regularizadas.

### `BR-017` — Tratamento de Categorias Desconhecidas na Importação
- Quando um JSON contém uma matéria ou segmento de caminho inexistente na taxonomia do usuário, o sistema identifica o caminho completo na prévia, sugere eventuais correspondências similares existentes e exige decisão explícita do usuário: **(a) mapear para categoria existente** ou **(b) criar a nova categoria/ramo**. É proibida associação silenciosa a uma categoria existente apenas por similaridade.

---

## 3. Regras de Importação, Histórico, Filtros e Segurança (`BR-018` a `BR-024`)

### `BR-018` — Atomicidade Transacional da Importação JSON
- A gravação de uma importação confirmada (criação/atualização de prova, criação de novas categorias aprovadas, inserção de questões/respostas e registro de lote `import_batch`) ocorre integralmente em uma única transação ACID. Falha ou cancelamento durante a prévia ou commit não grava nenhum registro parcial.

### `BR-019` — Importação Repetida e Importação Corrigida
- O sistema calcula o hash do payload JSON normalizado para detectar reenvio idêntico já importado, exibindo alerta explícito antes de confirmar.
- Quando a importação aponta para uma prova já existente, o usuário escolhe explicitamente entre: **(a) cancelar**, **(b) importar como nova prova** ou **(c) aplicar como importação corrigida** (atualizando questões existentes por `questionNumber`, marcando a prova como `CORRECTED` e recalculando indicadores com registro de auditoria).

### `BR-020` — Recálculo Automático e Rastreabilidade de Alterações
- Qualquer alteração em resposta marcada, gabarito oficial, status de anulação, regra de pontuação ou classificação taxonômica recalcula imediatamente os indicadores da prova, da taxonomia e do dashboard, marcando a prova como `CORRECTED` (quando já analisada) e registrando a mudança na trilha histórica.

### `BR-021` — Comparação Justa entre Provas Heterogêneas
- Ao comparar provas com quantidades distintas de questões ou regras diferentes de pontuação, o comparador prioriza indicadores normalizados (**Aproveitamento Geral %**, **Precisão %** e **Variação em pontos percentuais `p.p.`**), apresentando a **Pontuação Líquida** acompanhada da pontuação máxima e da regra da respectiva prova.
- Se uma matéria ou assunto existir em apenas uma das provas comparadas, a célula ausente exibe `—` (não avaliada naquela prova), nunca `0%`.

### `BR-022` — Consistência de Filtros Combinados
- Selecionar uma matéria restringe o seletor de assuntos àquela matéria; selecionar um assunto/subassunto inclui toda a sua subárvore descendente.
- Combinações válidas que não possuam questões correspondentes exibem estado vazio amigável com botão "Limpar filtros", nunca erro de aplicação.

### `BR-023` — Isolamento Multi-Tenant por Usuário Proprietário
- Toda leitura, criação, edição, importação e exclusão é restrita ao `user_id` autenticado na sessão do servidor.

### `BR-024` — Sem Integração Direta com API de IA no MVP
- Nenhuma chamada externa a APIs de LLM (Gemini, OpenAI, etc.) existe no MVP; a plataforma atua exclusivamente como validadora e processadora do contrato JSON produzido externamente.

---

## 4. Testes Conceituais do Motor de Avaliação (`TC-MATH-01` a `TC-MATH-08`)

Estes 8 cenários validam matematicamente o Motor de Avaliação e constituirão a base direta da suíte unitária automatizada no Marco de implementação.

### `TC-MATH-01` — Todas Corretas
- **Configuração:** 10 questões; regra tradicional (`+1 / 0 / 0`); política `EXCLUDE_FROM_TOTAL`.
- **Entrada:** 10 certas, 0 erradas, 0 em branco, 0 anuladas, 0 pendentes.
- **Resultado esperado:**
  - $N_{\text{total}} = 10$, $N_v = 10$, $N_c = 10$, $N_w = 0$, $N_b = 0$, $N_a = 0$.
  - $P_{\text{bruta}} = 10{,}00$, $P_{\text{liq}} = 10{,}00$.
  - Aproveitamento = `100,00%`, Precisão = `100,00%`, Taxa de resposta = `100,00%`.

### `TC-MATH-02` — Todas Incorretas
- **Configuração:** 10 questões; regra tradicional (`+1 / 0 / 0`); política `EXCLUDE_FROM_TOTAL`.
- **Entrada:** 0 certas, 10 erradas, 0 em branco, 0 anuladas.
- **Resultado esperado:**
  - $N_{\text{total}} = 10$, $N_v = 10$, $N_c = 0$, $N_w = 10$, $N_b = 0$, $N_a = 0$.
  - $P_{\text{bruta}} = 0{,}00$, $P_{\text{liq}} = 0{,}00$.
  - Aproveitamento = `0,00%`, Precisão = `0,00%`, Taxa de resposta = `100,00%`.

### `TC-MATH-03` — Todas em Branco
- **Configuração:** 10 questões; regra tradicional (`+1 / 0 / 0`); política `EXCLUDE_FROM_TOTAL`.
- **Entrada:** 0 certas, 0 erradas, 10 em branco, 0 anuladas.
- **Resultado esperado:**
  - $N_{\text{total}} = 10$, $N_v = 10$, $N_c = 0$, $N_w = 0$, $N_b = 10$, $N_a = 0$.
  - $P_{\text{bruta}} = 0{,}00$, $P_{\text{liq}} = 0{,}00$.
  - Aproveitamento = `0,00%`, Precisão = `null` (`N/A`), Taxa de resposta = `0,00%`.

### `TC-MATH-04` — Prova com Questões Anuladas (Comparação das Políticas)
- **Entrada base:** 11 questões: 7 certas, 1 errada, 2 em branco, 1 anulada; regra `+1 / 0 / 0`, peso `1`.
- **Subcaso 4A (`EXCLUDE_FROM_TOTAL` — Padrão):**
  - $N_{\text{total}} = 11$, $N_v = 10$, $N_a = 1$.
  - $P_{\text{bruta}} = 7{,}00$, $P_{\text{liq}} = 7{,}00$ (máximo `10,00`).
  - Aproveitamento = $7/10 = \text{70,00\%}$, Precisão = $7/8 = \text{87,50\%}$, Taxa de resposta = $8/10 = \text{80,00\%}$.
- **Subcaso 4B (`AWARD_ALL`):**
  - $N_{\text{total}} = 11$, $N_v = 10$, $N_a = 1$.
  - $P_{\text{bruta}} = 8{,}00$, $P_{\text{liq}} = 8{,}00$ (máximo `11,00`).
  - Aproveitamento = $7/10 = \text{70,00\%}$, Precisão = $7/8 = \text{87,50\%}$, Taxa de resposta = $8/10 = \text{80,00\%}$.
- **Subcaso 4C (`CUSTOM_POINTS` com `annulledCustomPoints = 0.5`):**
  - $P_{\text{bruta}} = 7{,}50$, $P_{\text{liq}} = 7{,}50$; percentuais pedagógicos permanecem inalterados sobre $N_v = 10$.

### `TC-MATH-05` — Prova com Penalização por Erro (Modelo Cebraspe)
- **Configuração:** 10 questões; regra `+1 / -1 / 0`; política `EXCLUDE_FROM_TOTAL`; `allowNegativeScore = true`.
- **Entrada:** 6 certas, 3 erradas, 1 em branco, 0 anuladas.
- **Resultado esperado:**
  - $N_{\text{total}} = 10$, $N_v = 10$.
  - $P_{\text{bruta}} = 6{,}00$, $P_{\text{liq}} = 6(1) + 3(-1) + 1(0) = 3{,}00$.
  - Aproveitamento = `60,00%`, Precisão = $6/9 = \text{66,67\%}$, Taxa de resposta = $9/10 = \text{90,00\%}$.
- **Variante negativa:** 2 certas, 5 erradas, 3 em branco → $P_{\text{bruta}} = 2{,}00$; $P_{\text{liq}} = -3{,}00$ (se `allowNegativeScore = true`) ou `0,00` (se `allowNegativeScore = false`).

### `TC-MATH-06` — Mistura Completa de Todas as Situações
- **Configuração:** 15 questões; regra `+1 / -1 / 0`; política `AWARD_ALL`; `allowNegativeScore = true`.
- **Entrada:** 7 certas, 3 erradas, 2 em branco, 2 anuladas, 1 pendente (gabarito ausente).
- **Resultado esperado:**
  - $N_{\text{total}} = 15$, $N_v = 12$ ($7+3+2$), $N_a = 2$, $N_p = 1$.
  - $P_{\text{bruta}} = 7(1) + 2(1) = 9{,}00$.
  - $P_{\text{liq}} = 7(1) + 3(-1) + 2(0) + 2(1) = 6{,}00$ (com aviso de 1 questão pendente).
  - Aproveitamento = $7/12 = \text{58,33\%}$, Precisão = $7/10 = \text{70,00\%}$, Taxa de resposta = $10/12 = \text{83,33\%}$.

### `TC-MATH-07` — Prova Sem Questões Respondidas (Apenas Brancos e Anuladas)
- **Configuração:** 12 questões; regra tradicional `+1 / 0 / 0`; política `EXCLUDE_FROM_TOTAL`.
- **Entrada:** 0 certas, 0 erradas, 10 em branco, 2 anuladas.
- **Resultado esperado:**
  - $N_{\text{total}} = 12$, $N_v = 10$, $N_b = 10$, $N_a = 2$.
  - $P_{\text{bruta}} = 0{,}00$, $P_{\text{liq}} = 0{,}00$.
  - Aproveitamento = `0,00%`, Precisão = `null` (`N/A` — denominador $0$), Taxa de resposta = `0,00%`.

### `TC-MATH-08` — Prova Sem Questões Válidas (Apenas Anuladas e Pendentes)
- **Configuração:** 5 questões; regra tradicional `+1 / 0 / 0`; política `EXCLUDE_FROM_TOTAL`.
- **Entrada:** 0 certas, 0 erradas, 0 em branco, 3 anuladas, 2 pendentes.
- **Resultado esperado:**
  - $N_{\text{total}} = 5$, $N_v = 0$, $N_a = 3$, $N_p = 2$.
  - $P_{\text{bruta}} = 0{,}00$, $P_{\text{liq}} = 0{,}00$.
  - Aproveitamento = `null` (`N/A`), Precisão = `null` (`N/A`), Taxa de resposta = `null` (`N/A`).
