# Glossário Oficial do Domínio — `GLOSSARY.md`

Este glossário estabelece a terminologia canônica usada em todos os documentos do produto, no contrato JSON, na interface do usuário e no código-fonte.

| Termo | Definição Oficial |
| --- | --- |
| **Acerto (`CORRECT`)** | Questão válida (não anulada e com dados completos) em que a resposta marcada pelo candidato coincide exatamente com o gabarito oficial. |
| **Alternativa** | Opção de resposta disponível em uma questão de múltipla escolha (ex.: `A`, `B`, `C`, `D`, `E`, podendo variar conforme a prova). |
| **Aproveitamento Geral (%)** | Indicador percentual de acertos sobre o total de questões válidas: `(Acertos / Questões Válidas) × 100`. Inclui questões em branco no denominador. |
| **Árvore de Taxonomia** | Estrutura hierárquica acíclica composta por matérias, assuntos e subassuntos sem limite fixo de profundidade. |
| **Assunto / Subassunto (Nó Taxonômico)** | Categoria hierárquica pertencente a uma matéria, identificada por um ID imutável (UUID), que pode conter subnós filhos e questões associadas. |
| **Banca Organizadora** | Instituição responsável pela elaboração e aplicação da prova (ex.: Cebraspe/CESPE, FGV, FCC, Cesgranrio, Vunesp). |
| **Caminho Hierárquico (`path`)** | Sequência ordenada de categorias desde o primeiro nível abaixo da matéria até a categoria final atribuída à questão (ex.: `["Benefícios", "Benefícios em espécie", "Salário-família", "Requisitos para concessão"]`). |
| **Categoria Desconhecida** | Caminho ou nó presente em um arquivo JSON importado que não corresponde exatamente a nenhuma categoria cadastrada na taxonomia do usuário. |
| **Categoria Final (Folha de Classificação)** | Nó mais específico do caminho hierárquico atribuído diretamente a uma questão. |
| **Certo ou Errado (`TRUE_FALSE`)** | Tipo de questão binária típica de bancas como Cebraspe, cuja resposta válida é Certo (`C`/`TRUE`) ou Errado (`E`/`FALSE`), além da opção de deixar em branco. |
| **Classificação Principal** | Vínculo primário de uma questão a uma matéria e a um nó específico da taxonomia (obrigatório para estatísticas por assunto no MVP). |
| **Concurso** | Certame público ou objetivo de preparação ao qual uma ou mais provas/simulados se referem (ex.: *"INSS 2026"*, *"Auditor Fiscal RFB"*). |
| **Em Branco (`BLANK`)** | Questão válida que o candidato **explicitamente** optou por não responder (abstenção). Não se confunde com questão anulada nem com campo ausente no JSON. |
| **Erro (`WRONG`)** | Questão válida em que o candidato marcou uma resposta diferente do gabarito oficial. |
| **Erro Recorrente** | Ocorrência repetida de erros em um mesmo assunto ou subassunto em duas ou mais provas/simulados distintos (ou acima de um limiar configurável). |
| **Gabarito Oficial (`officialAnswer`)** | Resposta considerada correta pela banca ou pelo gabarito de referência do simulado (pode sofrer retificação de preliminar para definitivo). |
| **IA Externa** | Ferramenta de inteligência artificial utilizada fora da plataforma pelo próprio usuário (ex.: ChatGPT, Gemini) para estruturar provas e gerar o JSON de importação. |
| **Importação JSON (Lote / `import_batch`)** | Operação transacional de envio ou colagem de um payload JSON padronizado contendo uma prova e suas questões analisadas, submetido à validação e prévia antes da gravação. |
| **Matéria (`Subject`)** | Disciplina principal do edital que atua como raiz de um conjunto de assuntos hierárquicos (ex.: *Direito Previdenciário*, *Língua Portuguesa*). |
| **Modalidade de Avaliação** | Formato predominante das questões da prova: Múltipla Escolha (`MULTIPLE_CHOICE`), Certo ou Errado (`TRUE_FALSE`) ou Mista (`MIXED`). |
| **Motor de Avaliação (Assessment Engine)** | Módulo de backend responsável por classificar deterministicamente cada questão e calcular pontuações e indicadores sem depender de cálculos da IA externa. |
| **Múltipla Escolha (`MULTIPLE_CHOICE`)** | Tipo de questão objetiva com duas ou mais alternativas configuráveis e exatamente uma alternativa correta. |
| **Nós Homônimos** | Duas ou mais categorias com o mesmo nome textual situadas em ramos diferentes da taxonomia (ex.: *"Concessão"* sob *Direito Previdenciário* e *"Concessão"* sob *Direito Administrativo*), mantidas independentes por IDs estáveis. |
| **Pendente / Inconsistente (`PENDING`)** | Estado de uma questão com informações obrigatórias ausentes ou conflitantes (ex.: falta gabarito em questão não anulada, ou estado da resposta não informado). Não entra como "em branco" nem contamina métricas de desempenho. |
| **Política de Anulação** | Regra da prova que define como questões anuladas impactam pontuação e denominador: `EXCLUDE_FROM_TOTAL` (padrão), `AWARD_ALL` ou `CUSTOM_POINTS`. |
| **Pontuação Bruta** | Soma dos pontos ganhos exclusivamente por acertos (e eventual pontuação atribuída a anuladas, conforme política), antes de descontar penalizações por erro. |
| **Pontuação Líquida** | Resultado final de pontos obtidos considerando acertos, penalizações por erro, pontuação de questões em branco e política de questões anuladas. |
| **Pontos Percentuais (`p.p.`)** | Diferença aritmética absoluta entre dois percentuais na comparação de provas (ex.: evoluir de `60%` para `75%` corresponde a `+15 p.p.`). |
| **Precisão nas Respondidas (%)** | Percentual de acerto considerando apenas as questões efetivamente respondidas pelo candidato: `(Acertos / (Acertos + Erros)) × 100`. |
| **Prova / Simulado (`Exam`)** | Avaliação cadastrada pelo usuário (concurso oficial, simulado próprio, simulado de terceiros, prova anterior ou personalizada) composta por um conjunto numerado de questões. |
| **Questão Anulada (`ANNULLED`)** | Questão invalidada pela banca ou marcada como anulada na prova. Nunca é contabilizada como erro ou em branco. |
| **Questão Válida** | Questão apta à avaliação de desempenho — isto é, questão que **não está pendente/inconsistente** e **não está excluída por anulação** (conforme a política definida). |
| **Roll-up (Consolidação Hierárquica)** | Agregação bottom-up dos indicadores dos nós descendentes nos respectivos nós ancestrais e matérias, deduplicada por questão para evitar contagem dupla. |
| **Taxa de Resposta (%)** | Percentual de questões válidas que o candidato efetivamente respondeu: `((Acertos + Erros) / Questões Válidas) × 100`. Complemento da taxa de abstenção. |
