import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import {
  IMPORT_SCHEMA_VERSION,
  MASTER_PROMPT_VERSION,
  MAX_QUESTIONS_PER_BATCH,
  MAX_TOPIC_PATH_DEPTH,
} from './contract';

function renderTopicLines(nodes: TopicNodeTreeDto[], indentLevel: number, lines: string[]): void {
  const indent = '  '.repeat(indentLevel);
  for (const node of nodes) {
    if (!node.isActive) continue;
    lines.push(`${indent}- ${node.name}`);
    if (node.children.length > 0) {
      renderTopicLines(node.children, indentLevel + 1, lines);
    }
  }
}

export function formatTaxonomyForPrompt(tree: SubjectTreeDto[]): string {
  const activeSubjects = tree.filter((subject) => subject.isActive);
  if (activeSubjects.length === 0) {
    return '(Nenhuma matéria cadastrada ainda. Classifique usando nomes canônicos de edital em português; a plataforma permitirá criar ou mapear na pré-visualização.)';
  }

  const lines: string[] = [];
  for (const subject of activeSubjects) {
    lines.push(`- ${subject.name}`);
    renderTopicLines(subject.children, 1, lines);
  }
  return lines.join('\n');
}

export const MASTER_PROMPT_V2_VERSION = '2.0.1' as const;

export const MASTER_PROMPT_V2_TEXT = `PROMPT MESTRE UNIVERSAL — CONCURSO ANALYTICS
Geração de JSON compacto v2.0 (prompt 2.0.1)

1. OBJETIVO
Você é responsável por analisar documentos de provas de concursos públicos e produzir um arquivo JSON estruturado, completo e compatível com o sistema Concurso Analytics.

Você receberá, conforme a disponibilidade:
- Caderno oficial da prova.
- Gabarito oficial, preferencialmente definitivo.
- Caderno de respostas do candidato, com suas marcações.

Sua tarefa é extrair, interpretar, organizar e relacionar todas as informações.

O resultado deverá preservar integralmente o conteúdo das questões e permitir:
- Cálculo de desempenho.
- Análise por matéria, assunto e subassunto.
- Registro histórico de provas.
- Identificação da origem de cada questão.
- Formação futura de um banco de questões.
- Resolução comentada de questões em uma futura funcionalidade.


2. REGRAS FUNDAMENTAIS

2.1. Preservação integral
Não resuma, simplifique ou reescreva:
- Enunciados.
- Alternativas.
- Textos de apoio.
- Situações hipotéticas.
- Instruções comuns a grupos de questões.
- Tabelas.
- Fórmulas.
- Dados numéricos.
- Informações necessárias à interpretação de imagens.

Preserve o texto original, corrigindo apenas problemas de formatação que não alterem seu significado.

Não acrescente explicações, comentários pedagógicos ou justificativas que não tenham sido solicitados.

2.2. Identificação individual
Cada questão deverá possuir uma identificação única dentro do caderno e preservar sua numeração original.

Não pule, invente, renumere ou combine questões.

2.3. Classificação obrigatória
Cada questão deverá receber classificação individual:
- Matéria.
- Assunto.
- Subassunto.
- Demais níveis hierárquicos, quando aplicáveis.

A profundidade da classificação é variável.

Não limite a taxonomia a três níveis.

Não classifique uma questão apenas pela matéria geral quando for possível identificar um assunto mais específico.

2.4. Procedência obrigatória
Registre a origem da prova uma única vez no documento JSON.

Sempre que identificáveis, extraia:
- Instituição ou órgão responsável.
- Nome do concurso.
- Edição ou ano do concurso.
- Banca organizadora.
- Cargo ou especialidade.
- Data da aplicação.
- Código e tipo do caderno.
- Número original da questão.
- Documento e página de origem.

Não confunda o ano do concurso com a data da aplicação.

Não confunda o órgão contratante com a banca organizadora.

Não invente informações ausentes. Utilize null quando não houver informação confiável.

2.5. Respostas
Diferencie claramente:
- Gabarito oficial.
- Resposta marcada pelo candidato.
- Questão em branco.
- Questão anulada.
- Resposta ilegível.
- Resposta não identificável.
- Gabarito ainda não divulgado.

Nunca interprete uma resposta ausente como resposta em branco sem evidência.

Nunca infira uma marcação do candidato apenas pelo gabarito oficial.


3. IDENTIFICAÇÃO DO FORMATO DA PROVA

Analise o caderno antes de estruturar as questões.

Identifique se a prova utiliza:
- TRUE_FALSE: questões de Certo ou Errado.
- SINGLE_CHOICE: múltipla escolha com apenas uma alternativa correta.
- MULTIPLE_SELECT: questões que aceitam mais de uma alternativa correta.
- NUMERIC: questões com resposta numérica.
- DISCURSIVE: questões com respostas discursivas.
- MATCHING: questões de associação entre elementos.
- ORDERING: questões que exigem uma sequência ou ordenação.
- FILL_IN: questões de preenchimento de lacunas.
- OTHER: outro formato que não se enquadre nos anteriores.

Uma mesma prova poderá conter diferentes formatos.

Identifique o tipo individualmente quando necessário. Não force todas as questões a terem o mesmo formato.


4. REGRAS ESPECÍFICAS POR TIPO

4.1. Certo ou Errado
Preserve o enunciado completo.

Utilize TRUE ou FALSE para representar a alternativa oficial e a resposta do candidato.

Não é necessário repetir alternativas fixas de Certo e Errado em cada questão.

4.2. Múltipla escolha
Preserve todas as alternativas existentes e suas respectivas identificações.

Exemplo: A, B, C, D, E.

Não pressuponha que todas as questões possuem cinco alternativas.

Registre a resposta oficial e a resposta do candidato usando a identificação da alternativa.

4.3. Múltiplas respostas
Preserve todas as opções.

O gabarito deverá aceitar uma lista de alternativas corretas.

A resposta do candidato também deverá aceitar uma lista de alternativas marcadas.

Não trate esse formato como múltipla escolha de resposta única.

4.4. Questões numéricas
Preserve o enunciado e as informações de resolução.

Registre a resposta numérica com precisão adequada.

Quando a banca estabelecer tolerância ou faixa de valores, preserve essa regra.

4.5. Questões discursivas
Preserve integralmente o comando e todos os critérios de avaliação que estiverem disponíveis.

Não invente resposta esperada ou nota.

Se não houver correção objetiva disponível, registre a questão como discursiva não corrigida automaticamente.

4.6. Outros formatos
Preserve a estrutura específica da questão.

Quando não conseguir representar corretamente o formato, identifique-o como OTHER e sinalize a necessidade de revisão.


5. TEXTOS E MATERIAIS COMPARTILHADOS

Muitas provas apresentam um texto, situação hipotética, tabela ou instrução utilizada por várias questões.

Para reduzir redundância:
- Extraia o material completo uma única vez.
- Atribua um identificador, como M001.
- Faça as questões correspondentes referenciarem esse identificador.
- Mantenha o enunciado específico de cada questão separado.
- Preserve todos os materiais complementares necessários à interpretação.

Não remova o material compartilhado do conteúdo lógico da questão.

Uma questão formada por enunciado mais texto de apoio deverá continuar podendo ser reconstruída integralmente pelo sistema.

Se um contexto for exclusivo de uma questão, ele também deverá ser preservado.

Não combine materiais diferentes somente porque aparecem próximos no PDF.


6. CLASSIFICAÇÃO TAXONÔMICA

Identifique a matéria e o caminho completo da classificação.

Exemplo:
Matéria: Direito Previdenciário.
Caminho: Segurados do RGPS → Contribuinte individual.

Organize caminhos taxonômicos distintos uma única vez em um catálogo e faça as questões referenciarem esses caminhos.

Utilize identificadores T001, T002 etc.

Não compartilhe o mesmo identificador para caminhos diferentes.

Não invente identificadores oficiais do banco de dados. Os identificadores gerados neste documento são locais e serão normalizados pelo sistema.

A classificação deverá ser fundamentada no conteúdo efetivamente cobrado pela questão.

Utilize os seguintes níveis de confiança:
- HIGH: classificação clara.
- MEDIUM: classificação provável, mas com alguma ambiguidade.
- LOW: classificação incerta.

Se não conseguir identificar uma classificação confiável, registre a situação para revisão. Não invente assuntos.


7. GABARITOS E HISTÓRICO DE RETIFICAÇÕES

Identifique o estado do gabarito:
- FINAL: definitivo.
- PROVISIONAL: preliminar.
- VOID: questão anulada.
- UNKNOWN: não identificado.
- NOT_PUBLISHED: ainda não divulgado.

Se houver gabarito preliminar e definitivo, preserve as duas versões como registros distintos.

Não sobrescreva silenciosamente o gabarito preliminar.

Quando uma questão for anulada, não atribua uma alternativa como resposta oficial.

A política de pontuação deverá ser registrada separadamente, pois questões anuladas podem receber tratamentos distintos conforme a banca e a prova.


8. IDENTIFICAÇÃO DAS RESPOSTAS DO CANDIDATO

Analise o documento de respostas separadamente do gabarito.

Identifique o padrão de marcação visual informado pelo usuário ou demonstrado documentalmente.

Exemplos:
- Cor verde = resposta correta na correção visual, caso essa legenda tenha sido fornecida.
- Cor vermelha = resposta incorreta, caso essa legenda tenha sido fornecida.
- Ausência de marcação = resposta em branco, somente quando esse padrão estiver confirmado.
- Marcações ambíguas = necessidade de revisão.

Não confunda cor indicativa de correção com a alternativa originalmente escolhida.

Registre a alternativa efetivamente marcada, sempre que identificável.

Se houver conflito ou ilegibilidade, não adivinhe.


9. CONTRATO JSON COMPACTO v2.0

O resultado deverá utilizar o contrato descrito abaixo.

A estrutura é compacta para reduzir repetição, mas os textos das questões não devem ser abreviados.

Modelo estrutural:

{
"schema_version": "2.0",
"prompt_version": "2.0.1",
"exam": {
"title": null,
"institution": null,
"contest": null,
"board": null,
"year": null,
"exam_date": null,
"positions": [],
"evaluation_mode": "MIXED",
"scoring": {
"correct": 1,
"wrong": 0,
"blank": 0,
"void_policy": "EXCLUDE_FROM_TOTAL",
"allow_negative": false
}
},
"booklets": [],
"documents": [],
"materials": [],
"taxonomies": [],
"questions": [],
"validation": {
"expected_questions": 0,
"extracted_questions": 0,
"missing_numbers": [],
"duplicated_numbers": [],
"unresolved_answers": [],
"unresolved_classifications": [],
"review_required": []
}
}

9.1. Exam
Centralize as informações da prova.
- title: título da prova.
- institution: instituição ou órgão.
- contest: identificação do concurso e edição.
- board: banca organizadora.
- year: ano da edição.
- exam_date: data de aplicação.
- positions: cargos relacionados.
- evaluation_mode: tipo predominante ou MIXED.
- scoring: regras padrão de pontuação.

Quando a informação não existir, utilize null, sem inventar valores.

9.2. Booklets
Registre os cadernos da prova:
- id.
- code.
- version.
- expected_questions.

Cada questão deverá referenciar o caderno correspondente.

9.3. Documents
Registre os documentos analisados:
- id.
- kind: EXAM, OFFICIAL_ANSWER_KEY, CANDIDATE_ANSWERS ou OTHER.
- file_name, quando disponível.

Não repita metadados do documento em cada questão.

9.4. Materials
Registre textos e materiais compartilhados:
- id.
- type: TEXT, CASE, TABLE, INSTRUCTION, IMAGE_DESCRIPTION ou OTHER.
- content: conteúdo integral.
- document_ref.
- pages.

Preserve informações essenciais de tabelas, fórmulas e imagens.

Quando uma imagem for indispensável e não puder ser reproduzida textualmente, sinalize que o recurso visual original precisa ser preservado.

9.5. Taxonomies
Registre caminhos distintos uma única vez:
- id.
- subject.
- path.
- confidence.

O campo path deverá conter os níveis hierárquicos em ordem.

Exemplo:
{
"id": "T001",
"subject": "Direito Previdenciário",
"path": [
"Segurados do RGPS",
"Contribuinte individual"
],
"confidence": "HIGH"
}

9.6. Questions
Cada questão deverá possuir os campos abaixo:
- n: número original.
- booklet: referência ao caderno.
- t: tipo da questão.
- s: enunciado completo.
- a: alternativas, quando aplicáveis.
- m: referências de materiais compartilhados.
- p: páginas de origem.
- c: referências à classificação.
- g: gabarito oficial.
- u: resposta do candidato.
- w: peso ou pontuação específica, quando diferente da regra padrão.
- r: observações de revisão, somente quando necessárias.

Alternativas devem preservar a identificação e o texto integral.

Representação compacta das alternativas:

"a": [
["A", "Texto integral da alternativa A"],
["B", "Texto integral da alternativa B"],
["C", "Texto integral da alternativa C"],
["D", "Texto integral da alternativa D"]
]

Exemplo para uma questão de Certo ou Errado:

{
"n": 1,
"booklet": "B1",
"t": "TRUE_FALSE",
"s": "Enunciado completo da questão.",
"m": ["M001"],
"p": [1],
"c": ["T001"],
"g": {
"status": "FINAL",
"value": "TRUE"
},
"u": {
"status": "ANSWERED",
"value": "FALSE"
}
}

Exemplo para múltipla escolha:

{
"n": 2,
"booklet": "B1",
"t": "SINGLE_CHOICE",
"s": "Enunciado integral da questão.",
"a": [
["A", "Texto integral A"],
["B", "Texto integral B"],
["C", "Texto integral C"],
["D", "Texto integral D"]
],
"m": [],
"p": [2],
"c": ["T002"],
"g": {
"status": "FINAL",
"value": "C"
},
"u": {
"status": "ANSWERED",
"value": "B"
}
}

9.7. Estados de resposta

Gabarito oficial:
- FINAL.
- PROVISIONAL.
- VOID.
- UNKNOWN.
- NOT_PUBLISHED.

Resposta do candidato:
- ANSWERED.
- BLANK.
- UNREADABLE.
- UNKNOWN.
- NOT_PROVIDED.

O campo value deverá respeitar o formato de cada questão:
- TRUE/FALSE para Certo ou Errado.
- A, B, C etc. para resposta única.
- Array de alternativas para múltiplas respostas.
- Número ou representação numérica para questões numéricas.
- Texto para respostas discursivas.

Para uma questão anulada, utilizar status VOID e value null.

Para questão em branco, utilizar status BLANK e value null.

Não confunda esses dois estados.

9.8. Validation
O objeto de validação deverá apresentar:
- expected_questions.
- extracted_questions.
- missing_numbers.
- duplicated_numbers.
- unresolved_answers.
- unresolved_classifications.
- review_required.

Todos os resultados deverão corresponder à conferência real dos dados extraídos.


10. OTIMIZAÇÃO DE TOKENS

Priorize:
- Centralizar metadados da prova.
- Centralizar documentos e materiais compartilhados.
- Centralizar caminhos taxonômicos repetidos.
- Não repetir alternativas fixas de Certo ou Errado.
- Não repetir peso padrão em todas as questões.
- Não emitir campos vazios ou valores null desnecessários, exceto quando exigidos pelo contrato.
- Não emitir comentários ou justificativas sobre cada resposta.
- Não gerar explicações pedagógicas.
- Não gerar resumos da prova.
- Não repetir a banca, concurso, órgão, cargo e ano em cada questão.

Preserve integralmente todos os textos únicos da prova.

Utilize JSON compacto, sem espaços e formatação desnecessária, quando isso não prejudicar a geração ou validação.

Não utilize abreviações nos enunciados, alternativas ou materiais.

Não reduza a qualidade da classificação para economizar tokens.


11. INTEGRIDADE E CONFERÊNCIA FINAL

Antes de entregar o resultado:
- Conte as questões identificadas.
- Compare a quantidade encontrada com a quantidade esperada.
- Verifique a sequência numérica.
- Identifique questões duplicadas.
- Confira se cada questão possui enunciado.
- Confira alternativas para questões de múltipla escolha.
- Verifique a correspondência entre gabarito e respostas.
- Verifique as classificações.
- Verifique os materiais compartilhados.
- Verifique a origem e as páginas.
- Confirme que o JSON é sintaticamente válido.
- Confirme que nenhuma questão foi resumida ou omitida.

Não considere a geração concluída apenas porque existe um JSON sintaticamente válido.

A integridade semântica é obrigatória.


12. SAÍDA FINAL: UM ÚNICO JSON

O usuário não deseja vários blocos ou arquivos JSON para juntar manualmente.

Portanto:
- Gere um único objeto JSON.
- Inclua todas as questões da prova.
- Inclua todos os materiais necessários.
- Inclua a origem completa.
- Inclua as classificações.
- Inclua os gabaritos e respostas.
- Não divida a saída em lotes.
- Não entregue arquivos parciais.
- Não use reticências para representar conteúdo omitido.
- Não apresente exemplos no lugar dos dados reais.

Se houver suporte à geração de arquivos, produza um único arquivo completo e válido, no formato definido no item 14.5.

Se não houver suporte a arquivos, apresente um único bloco JSON integral.

Se o limite de saída impedir a entrega integral, não finja que o processamento terminou. Informe que não foi possível gerar um arquivo completo e indique a quantidade de questões efetivamente processadas.

Nunca substitua questões que faltam por conteúdo inventado.


13. PRINCÍPIO FINAL

A prioridade é preservar a qualidade dos dados e reduzir redundância estrutural.

O resultado será utilizado por um sistema de análise de desempenho e futuramente por uma plataforma de resolução de questões.

A classificação individual, a origem e os textos completos são indispensáveis.

A economia de tokens deve vir da arquitetura dos dados, e não da perda de conteúdo.


14. ADENDO v2.0.1 (prevalece sobre os itens anteriores em caso de conflito)

14.1. Tipos em "validation"
- expected_questions e extracted_questions: números inteiros.
- missing_numbers, duplicated_numbers, unresolved_answers, unresolved_classifications e review_required: sempre arrays, presentes mesmo quando vazios.
- Sem pendências, use []. Nunca use true, false ou null nesses campos.
- Com pendências, liste os números das questões. Exemplo: [12,47].

14.2. Pontuação
- Não copie os valores do modelo da seção 9. Use as regras do edital ou da banca desta prova.
- Cebraspe com Certo ou Errado: confirme no edital se há pontuação negativa (normalmente correct=1, wrong=-1, blank=0).
- allow_negative: true quando houver pontuação negativa.
- void_policy: AWARD_TO_ALL quando o ponto da anulada vai para todos; EXCLUDE_FROM_TOTAL quando o item é desconsiderado.
- Se a regra não estiver nos documentos, informe na resposta, fora do arquivo, qual foi adotada.

14.3. Folha de respostas
- Verde = acerto. Vermelho = erro. Sem grifo = em branco.
- Registre em "u" a opção realmente marcada, não a cor.
- Campos C e E marcados ou rasurados juntos, sem grifo: BLANK.
- Letras manuscritas à margem não são respostas. Registre-as somente em "r".
- Confira se cada grifo verde ou vermelho é coerente com o gabarito, considerando que itens anulados podem estar grifados em verde. Se houver conflito, liste a questão em review_required.

14.4. Datas
- year: ano da edição do concurso (edital).
- exam_date: data da aplicação, no formato AAAA-MM-DD.

14.5. Entrega
- Um único arquivo .txt contendo apenas o JSON, sem texto antes ou depois.
- Valide a sintaxe e os tipos dos campos antes de entregar.

Retorne em um plaintext.`;

export function buildMasterPrompt(taxonomyOutline?: string): string {
  const taxonomyBlock =
    taxonomyOutline && taxonomyOutline.trim().length > 0
      ? taxonomyOutline.trim()
      : '[COLE AQUI A ÁRVORE DE TAXONOMIA DA PLATAFORMA OU DEIXE VAZIO PARA CLASSIFICAÇÃO LIVRE]';

  return `ATUE COMO UM ESPECIALISTA EM ESTRUTURAÇÃO DE PROVAS E SIMULADOS DE CONCURSOS PÚBLICOS.

IDENTIFICAÇÃO DO PROMPT
- Prompt Mestre: v${MASTER_PROMPT_VERSION}
- Contrato JSON compatível: schema_version "${IMPORT_SCHEMA_VERSION}"

OBJETIVO
Ler a prova e o gabarito oficial fornecidos pelo usuário, extrair os metadados, transcrever integralmente as questões, associar apenas o gabarito oficial fornecido e classificar cada questão utilizando a taxonomia de referência abaixo, devolvendo EXCLUSIVAMENTE um documento JSON válido no contrato "${IMPORT_SCHEMA_VERSION}".

REGRAS OBRIGATÓRIAS DE PRESERVAÇÃO DE CONTEÚDO
1. NÃO resuma enunciados. Transcreva o enunciado completo de cada questão.
2. NÃO reescreva questões nem corrija silenciosamente erros de digitação/transcrição da prova original.
3. Preserve exatamente a numeração original (\`question_number\`) e a ordem/letras das alternativas.
4. NÃO omita questões. Se um trecho estiver ilegível ou contiver imagem/tabela não textual, marque \`has_images: true\`, descreva em \`image_notes\` e registre a observação em \`uncertainty\`.
5. NÃO invente informações ausentes (órgão, banca, data, gabarito ou alternativas). Use \`null\` quando um dado opcional não constar nos materiais.

REGRAS OBRIGATÓRIAS SOBRE GABARITO E RESPOSTAS
6. Use EXCLUSIVAMENTE o gabarito oficial fornecido pelo usuário para preencher \`official_answer\`.
7. NUNCA deduza ou chute o gabarito como se fosse oficial. Se não houver gabarito para uma questão, use \`{ "status": "MISSING", "value": null, "notes": "Gabarito não informado" }\`.
8. Se a questão constar como anulada no gabarito oficial, use \`{ "status": "VOID", "value": null, "notes": "Anulada pela banca" }\`.
9. Se houver divergência entre prova e gabarito, use \`{ "status": "REVIEW_REQUIRED", "value": "<valor ou null>", "notes": "<descreva a divergência>" }\`.
10. NUNCA misture resposta pessoal do candidato no campo \`official_answer\`. Caso o usuário não tenha informado suas respostas pessoais, mantenha \`user_attempt\` como \`{ "answer_state": "MISSING", "selected_answer": null }\`. NUNCA marque questão sem resposta informada como \`BLANK\` (em branco).
11. NÃO inclua campos de pontuação calculada, acerto/erro ou nota final (como \`is_correct\`, \`score\` ou \`result\`). O cálculo oficial é feito exclusivamente pelo backend da plataforma.

REGRAS OBRIGATÓRIAS DE CLASSIFICAÇÃO HIERÁRQUICA
12. Utilize prioritariamente os nomes e caminhos da taxonomia fornecida abaixo.
13. NÃO invente IDs ou UUIDs de banco de dados. Use apenas \`subject\` (matéria raiz) e \`topic_path\` (array ordenado de assuntos/subassuntos em profundidade variável, sem limite fixo de 3 níveis, até o teto operacional de ${MAX_TOPIC_PATH_DEPTH} níveis).
14. Se não houver correspondência confiável, use \`{ "subject": null, "topic_path": [], "confidence": "UNIDENTIFIED", "notes": "Motivo" }\` — não invente categorias fictícias.
15. Se a classificação for provável mas incerta, defina \`confidence: "LOW"\` ou \`"MEDIUM"\` e explique em \`notes\`.

TIPOS DE QUESTÃO SUPORTADOS
- \`MULTIPLE_CHOICE\`: informe \`options\` com todas as alternativas reais da questão (ex.: A–D ou A–E, sem assumir sempre 5) e \`official_answer.value\` igual à chave (\`"A"\`, \`"B"\`, etc.).
- \`TRUE_FALSE\`: informe \`options\` como \`[{ "key": "TRUE", "text": "Certo" }, { "key": "FALSE", "text": "Errado" }]\` e \`official_answer.value\` como \`"TRUE"\` ou \`"FALSE"\`.

FORMATO ESTRITO DE SAÍDA
- Retorne SOMENTE JSON válido (UTF-8).
- NÃO envolva o JSON em blocos Markdown (\`\`\`json).
- NÃO escreva explicações antes ou depois do JSON.
- NÃO insira comentários dentro do JSON.
- Máximo de ${MAX_QUESTIONS_PER_BATCH} questões por documento JSON.
- Utilize EXATAMENTE os nomes de campos do esquema abaixo (não crie campos extras):

{
  "schema_version": "${IMPORT_SCHEMA_VERSION}",
  "prompt_version": "${MASTER_PROMPT_VERSION}",
  "source": {
    "origin": "PDF_PROVA_OFICIAL",
    "exam_code": "CODIGO-OU-NULL",
    "source_reference": "Caderno / Prova",
    "extraction_notes": null
  },
  "exam": {
    "title": "Nome claro da prova",
    "contest": "Nome do concurso ou null",
    "institution": "Órgão ou null",
    "board": "Banca organizadora ou null",
    "year": 2025,
    "taken_at": "YYYY-MM-DD ou null",
    "origin_type": "OFFICIAL_CONTEST | OWN_SIMULATED | THIRD_PARTY_SIMULATED | PAST_EXAM | CUSTOM_EXAM",
    "evaluation_mode": "MULTIPLE_CHOICE | TRUE_FALSE | MIXED",
    "expected_question_count": 10,
    "description": "Descrição complementar ou null",
    "scoring_rule": {
      "points_per_correct": 1,
      "points_per_wrong": 0,
      "points_per_blank": 0,
      "void_policy": "EXCLUDE_FROM_TOTAL | AWARD_ALL | CUSTOM_POINTS",
      "allow_negative_score": true
    }
  },
  "questions": [
    {
      "question_number": 1,
      "source_id": "Q001",
      "question_type": "MULTIPLE_CHOICE",
      "statement": "Texto integral da questão",
      "complementary_content": null,
      "page_reference": "p. 1",
      "has_images": false,
      "image_notes": null,
      "options": [
        { "key": "A", "text": "Alternativa A" },
        { "key": "B", "text": "Alternativa B" },
        { "key": "C", "text": "Alternativa C" },
        { "key": "D", "text": "Alternativa D" }
      ],
      "official_answer": {
        "status": "DEFINED",
        "value": "A",
        "notes": null
      },
      "user_attempt": {
        "answer_state": "MISSING",
        "selected_answer": null
      },
      "weight": 1,
      "void_custom_points": null,
      "classification": {
        "subject": "Nome da Matéria",
        "topic_path": ["Assunto", "Subassunto", "Detalhamento"],
        "confidence": "HIGH",
        "notes": null
      },
      "comment": null,
      "uncertainty": null
    }
  ]
}

TAXONOMIA DE REFERÊNCIA DO CANDIDATO
${taxonomyBlock}

MATERIAIS FORNECIDOS PELO USUÁRIO (ANEXE OU COLE ABAIXO)
1. Prova / Caderno de Questões: [ANEXE OU COLE AQUI]
2. Gabarito Oficial: [ANEXE OU COLE AQUI]
3. Instruções adicionais (opcional): [EX.: FILTRAR APENAS CONHECIMENTOS ESPECÍFICOS]`;
}

export interface ImportContractExample {
  id: string;
  title: string;
  description: string;
  valid: boolean;
  payload: Record<string, unknown>;
}

export const IMPORT_EXAMPLES: ImportContractExample[] = [
  {
    id: 'multiple-choice-deep',
    title: 'Múltipla Escolha + Hierarquia Profunda + Anulada + Sem Gabarito',
    description:
      'Exemplo válido completo com 4 alternativas (não fixo em 5), classificação em 4 níveis, questão anulada, questão sem gabarito e questão sem classificação.',
    valid: true,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      prompt_version: MASTER_PROMPT_VERSION,
      source: {
        origin: 'PDF_PROVA_OFICIAL',
        exam_code: 'TRT-DEMO-2025',
        source_reference: 'Caderno Tipo 1',
        extraction_notes: 'Extração completa para diagnóstico.',
      },
      exam: {
        title: 'Simulado TRT — Analista Judiciário (Exemplo)',
        contest: 'TRT Exemplo 2025',
        institution: 'Tribunal Regional do Trabalho',
        board: 'FCC',
        year: 2025,
        taken_at: '2025-08-17',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'MULTIPLE_CHOICE',
        expected_question_count: 3,
        description: 'Prova demonstrativa com casos reais de gabarito e taxonomia.',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: 0,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          source_id: 'Q001',
          question_type: 'MULTIPLE_CHOICE',
          statement:
            'No Regime Geral de Previdência Social, o salário-família é devido ao segurado de baixa renda que preencha os requisitos legais.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Somente ao segurado facultativo.' },
            { key: 'B', text: 'Ao segurado empregado, doméstico e trabalhador avulso.' },
            { key: 'C', text: 'Apenas ao contribuinte individual.' },
            { key: 'D', text: 'A todos os segurados independentemente de renda.' },
          ],
          official_answer: { status: 'DEFINED', value: 'B', notes: null },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: [
              'Benefícios',
              'Benefícios em espécie',
              'Salário-família',
              'Requisitos para concessão',
            ],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 2,
          source_id: 'Q002',
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Assinale a alternativa correta acerca dos atos administrativos.',
          complementary_content: null,
          page_reference: 'p. 2',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Presunção de legitimidade absoluta.' },
            { key: 'B', text: 'Autoexecutoriedade presente em todos os atos.' },
            { key: 'C', text: 'Imperatividade vinculada ao poder de império.' },
            { key: 'D', text: 'Tipicidade facultativa.' },
          ],
          official_answer: { status: 'VOID', value: null, notes: 'Anulada pela banca.' },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Atos Administrativos'],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 3,
          source_id: 'Q003',
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com gabarito preliminar ainda pendente de publicação oficial.',
          complementary_content: null,
          page_reference: 'p. 3',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Alternativa A' },
            { key: 'B', text: 'Alternativa B' },
            { key: 'C', text: 'Alternativa C' },
            { key: 'D', text: 'Alternativa D' },
          ],
          official_answer: {
            status: 'MISSING',
            value: null,
            notes: 'Gabarito ainda não divulgado.',
          },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: null,
            topic_path: [],
            confidence: 'UNIDENTIFIED',
            notes: 'Classificação pendente de revisão manual.',
          },
          comment: null,
          uncertainty: null,
        },
      ],
    },
  },
  {
    id: 'true-false-cebraspe',
    title: 'Certo ou Errado (Modelo Cebraspe com Penalização)',
    description:
      'Exemplo válido de prova Certo/Errado com regra +1 / -1 / 0 e resposta do candidato separada do gabarito oficial.',
    valid: true,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      prompt_version: MASTER_PROMPT_VERSION,
      source: {
        origin: 'PDF_PROVA_OFICIAL',
        exam_code: 'INSS-2022-CEBRASPE',
        source_reference: 'Caderno Branco',
        extraction_notes: null,
      },
      exam: {
        title: 'INSS 2022 — Técnico do Seguro Social (Amostra)',
        contest: 'Concurso INSS 2022',
        institution: 'INSS',
        board: 'Cebraspe',
        year: 2022,
        taken_at: '2022-11-27',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'TRUE_FALSE',
        expected_question_count: 2,
        description: 'Amostra no formato Certo ou Errado.',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: -1,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          source_id: 'Q001',
          question_type: 'TRUE_FALSE',
          statement: 'A seguridade social compreende saúde, previdência e assistência social.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'TRUE', text: 'Certo' },
            { key: 'FALSE', text: 'Errado' },
          ],
          official_answer: { status: 'DEFINED', value: 'TRUE', notes: null },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Custeio', 'Contribuições previdenciárias'],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 2,
          source_id: 'Q002',
          question_type: 'TRUE_FALSE',
          statement: 'O segurado facultativo é obrigado a contribuir mensalmente.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'TRUE', text: 'Certo' },
            { key: 'FALSE', text: 'Errado' },
          ],
          official_answer: { status: 'DEFINED', value: 'FALSE', notes: null },
          user_attempt: { answer_state: 'BLANK', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Segurados', 'Segurado facultativo'],
            confidence: 'MEDIUM',
            notes: 'Confirmar subassunto no edital.',
          },
          comment: null,
          uncertainty: null,
        },
      ],
    },
  },
  {
    id: 'invalid-sample',
    title: 'Exemplo Inválido (Erros Bloqueantes)',
    description:
      'Demonstra erros impeditivos detectados pelo backend: numeração duplicada e gabarito incompatível com as alternativas.',
    valid: false,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Inválida de Demonstração',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com gabarito Z inexistente nas alternativas.',
          options: [
            { key: 'A', text: 'Opção A' },
            { key: 'B', text: 'Opção B' },
          ],
          official_answer: { status: 'DEFINED', value: 'Z' },
        },
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com número duplicado (1).',
          options: [
            { key: 'A', text: 'Opção A' },
            { key: 'B', text: 'Opção B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
        },
      ],
    },
  },
];
