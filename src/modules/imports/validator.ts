import { createHash } from 'node:crypto';
import {
  cleanTaxonomyLabel,
  normalizeTaxonomyLabel,
  type SubjectTreeDto,
  type TopicNodeTreeDto,
} from '@/modules/taxonomy/normalize';
import { adaptCompactV2ToExamImportPayload, COMPACT_V2_SCHEMA_VERSION } from './compact-v2-adapter';
import {
  examImportPayloadSchema,
  IMPORT_SCHEMA_VERSION,
  MAX_IMPORT_PAYLOAD_BYTES,
  MAX_QUESTIONS_PER_BATCH,
  SUPPORTED_SCHEMA_VERSIONS,
  type ExamImportPayload,
  type ImportQuestionInput,
  type ImportValidationIssue,
} from './contract';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const AI_FORBIDDEN_RESULT_KEYS = new Set([
  'is_correct',
  'isCorrect',
  'score',
  'points_obtained',
  'pointsObtained',
  'result',
  'outcome',
]);

const XSS_PATTERN = /<\s*script\b|javascript\s*:|on\w+\s*=\s*["']/i;

export interface ResolvedCategoryMatch {
  status: 'MATCHED' | 'UNKNOWN' | 'UNCLASSIFIED';
  pathKey: string;
  rawSubject: string | null;
  rawTopicPath: string[];
  resolvedSubjectId: string | null;
  resolvedTopicNodeId: string | null;
  resolvedPathLabel: string | null;
  missingFromLevel: string | null;
  suggestions: Array<{
    subjectId: string;
    topicNodeId: string | null;
    fullPath: string;
  }>;
}

export interface QuestionPreviewItem {
  questionNumber: number;
  sourceId: string | null;
  questionType: 'MULTIPLE_CHOICE' | 'TRUE_FALSE';
  statement: string;
  optionsCount: number;
  officialAnswerStatus: 'DEFINED' | 'MISSING' | 'VOID' | 'REVIEW_REQUIRED';
  officialAnswerValue: string | null;
  userAnswerState: 'ANSWERED' | 'BLANK' | 'MISSING';
  selectedAnswer: string | null;
  validationStatus: 'VALID' | 'WARNING' | 'ERROR';
  issues: ImportValidationIssue[];
  category: ResolvedCategoryMatch;
}

export interface UnknownCategoryGroup {
  pathKey: string;
  rawSubject: string;
  rawTopicPath: string[];
  displayPath: string;
  missingFromLevel: string;
  questionNumbers: number[];
  suggestions: Array<{
    subjectId: string;
    topicNodeId: string | null;
    fullPath: string;
  }>;
}

export interface ValidationPipelineResult {
  parsedPayload: ExamImportPayload | null;
  detectedSchemaVersion?: '1.0' | '2.0';
  sourceHash: string;
  issues: ImportValidationIssue[];
  blockingErrorCount: number;
  warningCount: number;
  infoCount: number;
  questionPreviews: QuestionPreviewItem[];
  unknownCategories: UnknownCategoryGroup[];
  summary: {
    totalQuestions: number;
    validQuestions: number;
    warningQuestions: number;
    errorQuestions: number;
    missingOfficialAnswerCount: number;
    voidQuestionsCount: number;
    unclassifiedCount: number;
    unknownCategoryQuestionsCount: number;
  };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const sorted: Record<string, unknown> = {};
    for (const [key, val] of entries) {
      sorted[key] = canonicalizeValue(val);
    }
    return sorted;
  }
  return value;
}

export function computeCanonicalSourceHash(value: unknown): string {
  const serialized = typeof value === 'string' ? value : JSON.stringify(canonicalizeValue(value));
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function buildCategoryPathKey(subject: string, topicPath: string[]): string {
  const segments = [
    normalizeTaxonomyLabel(subject),
    ...topicPath.map((segment) => normalizeTaxonomyLabel(segment)),
  ];
  return segments.join(' > ');
}

function scanDangerousAndForbiddenKeys(
  value: unknown,
  path: string,
  issues: ImportValidationIssue[],
  depth = 0,
): void {
  if (depth > 40 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      scanDangerousAndForbiddenKeys(item, `${path}[${index}]`, issues, depth + 1);
    });
    return;
  }

  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const fieldPath = path ? `${path}.${key}` : key;
    if (DANGEROUS_KEYS.has(key)) {
      issues.push({
        code: 'DANGEROUS_JSON_KEY',
        layer: 1,
        severity: 'ERROR',
        questionNumber: null,
        fieldPath,
        message: `Chave reservada não permitida no JSON: "${key}".`,
        resolutionHint:
          'Remova chaves reservadas de protótipo (__proto__, constructor, prototype).',
      });
    } else if (AI_FORBIDDEN_RESULT_KEYS.has(key)) {
      issues.push({
        code: 'AI_PRECALCULATED_FIELD_IGNORED',
        layer: 9,
        severity: 'WARNING',
        questionNumber: null,
        fieldPath,
        message: `Campo pré-calculado pela IA ("${key}") não é permitido no contrato oficial.`,
        resolutionHint:
          'Remova campos de acerto/pontuação calculados pela IA. O cálculo oficial é exclusivo do backend (BR-003).',
      });
    }
    scanDangerousAndForbiddenKeys(child, fieldPath, issues, depth + 1);
  }
}

function collectFlattenedTaxonomy(tree: SubjectTreeDto[]): Array<{
  subjectId: string;
  topicNodeId: string | null;
  normalizedSubject: string;
  normalizedSegments: string[];
  fullPath: string;
  normalizedFullPath: string;
}> {
  const entries: Array<{
    subjectId: string;
    topicNodeId: string | null;
    normalizedSubject: string;
    normalizedSegments: string[];
    fullPath: string;
    normalizedFullPath: string;
  }> = [];

  function walkTopic(
    subjectId: string,
    subjectName: string,
    normalizedSubject: string,
    node: TopicNodeTreeDto,
    parentSegments: string[],
    parentLabels: string[],
  ) {
    if (!node.isActive) return;
    const nodeNormalized = normalizeTaxonomyLabel(node.name);
    const currentSegments = [...parentSegments, nodeNormalized];
    const currentLabels = [...parentLabels, node.name];
    entries.push({
      subjectId,
      topicNodeId: node.id,
      normalizedSubject,
      normalizedSegments: currentSegments,
      fullPath: currentLabels.join(' > '),
      normalizedFullPath: [normalizedSubject, ...currentSegments].join(' > '),
    });
    for (const child of node.children) {
      walkTopic(subjectId, subjectName, normalizedSubject, child, currentSegments, currentLabels);
    }
  }

  for (const subject of tree) {
    if (!subject.isActive) continue;
    const subjectNormalized = normalizeTaxonomyLabel(subject.name);
    entries.push({
      subjectId: subject.id,
      topicNodeId: null,
      normalizedSubject: subjectNormalized,
      normalizedSegments: [],
      fullPath: subject.name,
      normalizedFullPath: subjectNormalized,
    });
    for (const child of subject.children) {
      walkTopic(subject.id, subject.name, subjectNormalized, child, [], [subject.name]);
    }
  }

  return entries;
}

export function resolveClassificationAgainstTree(
  classification: ImportQuestionInput['classification'],
  tree: SubjectTreeDto[],
  flattened?: ReturnType<typeof collectFlattenedTaxonomy>,
): ResolvedCategoryMatch {
  const rawSubject = classification?.subject ? cleanTaxonomyLabel(classification.subject) : null;
  const rawTopicPath = (classification?.topic_path ?? [])
    .map((segment) => cleanTaxonomyLabel(segment))
    .filter((segment) => segment.length > 0);

  if (!rawSubject) {
    return {
      status: 'UNCLASSIFIED',
      pathKey: '',
      rawSubject: null,
      rawTopicPath: [],
      resolvedSubjectId: null,
      resolvedTopicNodeId: null,
      resolvedPathLabel: null,
      missingFromLevel: null,
      suggestions: [],
    };
  }

  const normalizedSubject = normalizeTaxonomyLabel(rawSubject);
  const pathKey = buildCategoryPathKey(rawSubject, rawTopicPath);
  const activeSubjects = tree.filter((subject) => subject.isActive);
  const matchedSubject = activeSubjects.find(
    (subject) => normalizeTaxonomyLabel(subject.name) === normalizedSubject,
  );

  const flatEntries = flattened ?? collectFlattenedTaxonomy(tree);

  const buildSuggestions = () => {
    const targetLeaf =
      rawTopicPath.length > 0
        ? normalizeTaxonomyLabel(rawTopicPath[rawTopicPath.length - 1] ?? '')
        : normalizedSubject;

    const scored = flatEntries
      .map((entry) => {
        let score = 0;
        if (entry.normalizedSubject === normalizedSubject) score += 3;
        const leaf =
          entry.normalizedSegments.length > 0
            ? (entry.normalizedSegments[entry.normalizedSegments.length - 1] ?? '')
            : entry.normalizedSubject;
        if (leaf === targetLeaf) score += 5;
        else if (leaf.includes(targetLeaf) || targetLeaf.includes(leaf)) score += 2;
        else if (entry.normalizedFullPath.includes(targetLeaf)) score += 1;
        return { entry, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.entry.fullPath.localeCompare(b.entry.fullPath))
      .slice(0, 5);

    return scored.map(({ entry }) => ({
      subjectId: entry.subjectId,
      topicNodeId: entry.topicNodeId,
      fullPath: entry.fullPath,
    }));
  };

  if (!matchedSubject) {
    return {
      status: 'UNKNOWN',
      pathKey,
      rawSubject,
      rawTopicPath,
      resolvedSubjectId: null,
      resolvedTopicNodeId: null,
      resolvedPathLabel: null,
      missingFromLevel: rawSubject,
      suggestions: buildSuggestions(),
    };
  }

  // Caminha estritamente nivel a nivel sem pular ou confundir homonimos de outros ramos
  let currentChildren = matchedSubject.children.filter((child) => child.isActive);
  let resolvedNode: TopicNodeTreeDto | null = null;
  const resolvedLabels: string[] = [matchedSubject.name];

  for (const segment of rawTopicPath) {
    const normalizedSegment = normalizeTaxonomyLabel(segment);
    const nextNode = currentChildren.find(
      (child) => normalizeTaxonomyLabel(child.name) === normalizedSegment,
    );
    if (!nextNode) {
      return {
        status: 'UNKNOWN',
        pathKey,
        rawSubject,
        rawTopicPath,
        resolvedSubjectId: matchedSubject.id,
        resolvedTopicNodeId: resolvedNode?.id ?? null,
        resolvedPathLabel: null,
        missingFromLevel: segment,
        suggestions: buildSuggestions(),
      };
    }
    resolvedNode = nextNode;
    resolvedLabels.push(nextNode.name);
    currentChildren = nextNode.children.filter((child) => child.isActive);
  }

  return {
    status: 'MATCHED',
    pathKey,
    rawSubject,
    rawTopicPath,
    resolvedSubjectId: matchedSubject.id,
    resolvedTopicNodeId: resolvedNode?.id ?? null,
    resolvedPathLabel: resolvedLabels.join(' > '),
    missingFromLevel: null,
    suggestions: [],
  };
}

function validateQuestionBusinessRules(
  question: ImportQuestionInput,
  index: number,
  examEvaluationMode: 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'MIXED',
  examVoidPolicy: 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS',
): ImportValidationIssue[] {
  const qIssues: ImportValidationIssue[] = [];
  const qNum = question.question_number;
  const basePath = `questions[${index}]`;

  // Camada 3: verificacao defensiva contra padroes de script no texto
  const textsToCheck: Array<[string, string | null | undefined]> = [
    [`${basePath}.statement`, question.statement],
    [`${basePath}.complementary_content`, question.complementary_content],
    [`${basePath}.comment`, question.comment],
  ];
  for (const [fieldPath, textValue] of textsToCheck) {
    if (textValue && XSS_PATTERN.test(textValue)) {
      qIssues.push({
        code: 'POTENTIAL_SCRIPT_CONTENT',
        layer: 3,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath,
        message:
          'Conteúdo potencialmente malicioso (<script> ou manipulador JS) detectado no texto.',
        resolutionHint: 'Remova tags de script ou código executável antes de importar.',
      });
    }
  }

  // Camada 8: compatibilidade entre evaluation_mode da prova e question_type
  if (examEvaluationMode === 'MULTIPLE_CHOICE' && question.question_type !== 'MULTIPLE_CHOICE') {
    qIssues.push({
      code: 'QUESTION_TYPE_MODE_MISMATCH',
      layer: 8,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.question_type`,
      message: `A prova está configurada como MULTIPLE_CHOICE, mas a questão #${qNum} é TRUE_FALSE.`,
      resolutionHint:
        'Considere ajustar evaluation_mode da prova para MIXED ou revisar o tipo da questão.',
    });
  } else if (examEvaluationMode === 'TRUE_FALSE' && question.question_type !== 'TRUE_FALSE') {
    qIssues.push({
      code: 'QUESTION_TYPE_MODE_MISMATCH',
      layer: 8,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.question_type`,
      message: `A prova está configurada como TRUE_FALSE, mas a questão #${qNum} é MULTIPLE_CHOICE.`,
      resolutionHint:
        'Considere ajustar evaluation_mode da prova para MIXED ou revisar o tipo da questão.',
    });
  }

  // Camada 9: alternativas por tipo de questao
  const validOptionKeys = new Set<string>();
  if (question.question_type === 'MULTIPLE_CHOICE') {
    const options = question.options ?? [];
    if (options.length < 2) {
      qIssues.push({
        code: 'INSUFFICIENT_OPTIONS',
        layer: 9,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath: `${basePath}.options`,
        message: `Questão #${qNum} de múltipla escolha deve possuir pelo menos 2 alternativas.`,
        resolutionHint: 'Informe todas as alternativas reais da questão (ex.: A–D ou A–E).',
      });
    }
    const seenKeys = new Set<string>();
    options.forEach((opt, optIdx) => {
      const normalizedKey = opt.key.trim().toUpperCase();
      if (seenKeys.has(normalizedKey)) {
        qIssues.push({
          code: 'DUPLICATE_OPTION_KEY',
          layer: 9,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.options[${optIdx}].key`,
          message: `Alternativa duplicada "${opt.key}" na questão #${qNum}.`,
          resolutionHint: 'Cada alternativa da questão deve ter uma chave única.',
        });
      }
      seenKeys.add(normalizedKey);
      validOptionKeys.add(normalizedKey);
      if (opt.text && XSS_PATTERN.test(opt.text)) {
        qIssues.push({
          code: 'POTENTIAL_SCRIPT_CONTENT',
          layer: 3,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.options[${optIdx}].text`,
          message: `Conteúdo potencialmente malicioso detectado na alternativa "${opt.key}".`,
          resolutionHint: 'Remova tags de script antes de importar.',
        });
      }
    });
  } else {
    validOptionKeys.add('TRUE');
    validOptionKeys.add('FALSE');
    if (question.options && question.options.length > 0) {
      const invalidOpt = question.options.find(
        (opt) => !validOptionKeys.has(opt.key.trim().toUpperCase()),
      );
      if (invalidOpt) {
        qIssues.push({
          code: 'INVALID_TRUE_FALSE_OPTION',
          layer: 9,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.options`,
          message: `Alternativa "${invalidOpt.key}" inválida para questão TRUE_FALSE.`,
          resolutionHint: 'Para questões Certo/Errado, use apenas chaves "TRUE" e "FALSE".',
        });
      }
    }
  }

  // Camada 9: validacao do gabarito oficial
  const official = question.official_answer;
  if (official.status === 'DEFINED') {
    const normalizedVal = official.value?.trim().toUpperCase() ?? '';
    if (!normalizedVal) {
      qIssues.push({
        code: 'MISSING_OFFICIAL_ANSWER_VALUE',
        layer: 9,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath: `${basePath}.official_answer.value`,
        message: `Questão #${qNum} marcada com gabarito DEFINED, mas sem valor informado.`,
        resolutionHint: 'Informe o valor do gabarito oficial ou altere status para MISSING.',
      });
    } else if (validOptionKeys.size > 0 && !validOptionKeys.has(normalizedVal)) {
      qIssues.push({
        code: 'OFFICIAL_ANSWER_OUT_OF_OPTIONS',
        layer: 9,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath: `${basePath}.official_answer.value`,
        message: `Gabarito "${official.value}" da questão #${qNum} não corresponde às alternativas válidas (${Array.from(validOptionKeys).join(', ')}).`,
        resolutionHint: 'Corrija official_answer.value ou inclua a alternativa ausente.',
      });
    }
  } else if (official.status === 'MISSING') {
    qIssues.push({
      code: 'OFFICIAL_ANSWER_MISSING',
      layer: 9,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.official_answer`,
      message: `Questão #${qNum} está sem gabarito oficial (será marcada para revisão).`,
      resolutionHint:
        'Você poderá informar o gabarito oficial posteriormente antes de avaliar a prova.',
    });
  } else if (official.status === 'REVIEW_REQUIRED') {
    if (official.value && validOptionKeys.size > 0) {
      const normalizedVal = official.value.trim().toUpperCase();
      if (!validOptionKeys.has(normalizedVal)) {
        qIssues.push({
          code: 'OFFICIAL_ANSWER_OUT_OF_OPTIONS',
          layer: 9,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.official_answer.value`,
          message: `Gabarito em revisão "${official.value}" não pertence às alternativas válidas.`,
          resolutionHint: 'Corrija o valor ou defina-o como null até a revisão.',
        });
      }
    }
    qIssues.push({
      code: 'OFFICIAL_ANSWER_REVIEW_REQUIRED',
      layer: 9,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.official_answer`,
      message: `Questão #${qNum} sinalizada com gabarito passível de revisão${official.notes ? `: ${official.notes}` : '.'}`,
      resolutionHint: 'Revise a divergência entre prova e gabarito oficial.',
    });
  } else if (official.status === 'VOID') {
    if (examVoidPolicy === 'CUSTOM_POINTS' && question.void_custom_points == null) {
      qIssues.push({
        code: 'VOID_CUSTOM_POINTS_MISSING',
        layer: 8,
        severity: 'WARNING',
        questionNumber: qNum,
        fieldPath: `${basePath}.void_custom_points`,
        message: `Questão #${qNum} anulada com política CUSTOM_POINTS sem void_custom_points definido.`,
        resolutionHint: 'Informe void_custom_points ou revise a política de anuladas da prova.',
      });
    }
    qIssues.push({
      code: 'QUESTION_VOID',
      layer: 9,
      severity: 'INFO',
      questionNumber: qNum,
      fieldPath: `${basePath}.official_answer`,
      message: `Questão #${qNum} registrada como oficialmente anulada.`,
      resolutionHint:
        'O tratamento de pontuação seguirá a política configurada na prova no Marco 7.',
    });
  }

  // Camada 4: validacao da tentativa pessoal (separada do gabarito oficial)
  const attempt = question.user_attempt;
  if (attempt) {
    if (attempt.answer_state === 'ANSWERED') {
      const normalizedSelected = attempt.selected_answer?.trim().toUpperCase() ?? '';
      if (!normalizedSelected) {
        qIssues.push({
          code: 'ANSWERED_WITHOUT_VALUE',
          layer: 4,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.user_attempt.selected_answer`,
          message: `Questão #${qNum} marcada como ANSWERED sem selected_answer.`,
          resolutionHint: 'Informe selected_answer ou altere answer_state para BLANK ou MISSING.',
        });
      } else if (validOptionKeys.size > 0 && !validOptionKeys.has(normalizedSelected)) {
        qIssues.push({
          code: 'SELECTED_ANSWER_OUT_OF_OPTIONS',
          layer: 4,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: `${basePath}.user_attempt.selected_answer`,
          message: `Resposta marcada "${attempt.selected_answer}" não existe nas alternativas válidas da questão #${qNum}.`,
          resolutionHint: 'Corrija user_attempt.selected_answer.',
        });
      }
    } else if (attempt.selected_answer !== null && attempt.selected_answer !== undefined) {
      qIssues.push({
        code: 'NON_ANSWERED_WITH_VALUE',
        layer: 4,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath: `${basePath}.user_attempt`,
        message: `Questão #${qNum} com estado ${attempt.answer_state} não pode possuir selected_answer preenchido.`,
        resolutionHint:
          'Defina selected_answer como null para estados BLANK ou MISSING (BR-001/BR-002).',
      });
    }
  }

  if (question.uncertainty) {
    qIssues.push({
      code: 'EXTRACTION_UNCERTAINTY',
      layer: 9,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.uncertainty`,
      message: `Incerteza sinalizada na questão #${qNum}: ${question.uncertainty}`,
      resolutionHint: 'Revise a transcrição da questão antes ou após a importação.',
    });
  }

  if (question.classification?.confidence === 'LOW') {
    qIssues.push({
      code: 'LOW_CLASSIFICATION_CONFIDENCE',
      layer: 7,
      severity: 'WARNING',
      questionNumber: qNum,
      fieldPath: `${basePath}.classification.confidence`,
      message: `Classificação da questão #${qNum} marcada com baixa confiança pela IA externa.`,
      resolutionHint: 'Confira o assunto sugerido na pré-visualização.',
    });
  }

  return qIssues;
}

export function runImportValidationPipeline(
  rawJsonText: string,
  userTaxonomyTree: SubjectTreeDto[],
): ValidationPipelineResult {
  const issues: ImportValidationIssue[] = [];
  const emptySummary = {
    totalQuestions: 0,
    validQuestions: 0,
    warningQuestions: 0,
    errorQuestions: 0,
    missingOfficialAnswerCount: 0,
    voidQuestionsCount: 0,
    unclassifiedCount: 0,
    unknownCategoryQuestionsCount: 0,
  };

  // Camada 1: tamanho, nao-vazio e sintaxe JSON
  const byteSize = Buffer.byteLength(rawJsonText, 'utf8');
  if (byteSize === 0 || rawJsonText.trim().length === 0) {
    issues.push({
      code: 'EMPTY_PAYLOAD',
      layer: 1,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: '$',
      message: 'O conteúdo JSON está vazio.',
      resolutionHint: 'Envie um arquivo .json preenchido ou cole o JSON gerado pela IA.',
    });
    return {
      parsedPayload: null,
      sourceHash: computeCanonicalSourceHash(''),
      issues,
      blockingErrorCount: 1,
      warningCount: 0,
      infoCount: 0,
      questionPreviews: [],
      unknownCategories: [],
      summary: emptySummary,
    };
  }

  if (byteSize > MAX_IMPORT_PAYLOAD_BYTES) {
    issues.push({
      code: 'PAYLOAD_TOO_LARGE',
      layer: 1,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: '$',
      message: `O arquivo excede o limite máximo permitido de 2 MB (${(byteSize / (1024 * 1024)).toFixed(2)} MB).`,
      resolutionHint: 'Divida a prova em lotes menores (máximo 2 MB e 300 questões por lote).',
    });
    return {
      parsedPayload: null,
      sourceHash: computeCanonicalSourceHash(rawJsonText.slice(0, 1024)),
      issues,
      blockingErrorCount: 1,
      warningCount: 0,
      infoCount: 0,
      questionPreviews: [],
      unknownCategories: [],
      summary: emptySummary,
    };
  }

  let rawParsed: unknown;
  try {
    rawParsed = JSON.parse(rawJsonText);
  } catch (err) {
    const parseMessage = err instanceof Error ? err.message : 'Erro de sintaxe JSON.';
    issues.push({
      code: 'INVALID_JSON_SYNTAX',
      layer: 1,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: '$',
      message: `JSON malformado: ${parseMessage}`,
      resolutionHint:
        'Verifique aspas, vírgulas, chaves e remova blocos Markdown (```json) antes ou depois do JSON.',
    });
    return {
      parsedPayload: null,
      sourceHash: computeCanonicalSourceHash(rawJsonText),
      issues,
      blockingErrorCount: 1,
      warningCount: 0,
      infoCount: 0,
      questionPreviews: [],
      unknownCategories: [],
      summary: emptySummary,
    };
  }

  if (rawParsed === null || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
    issues.push({
      code: 'INVALID_ROOT_TYPE',
      layer: 2,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: '$',
      message:
        'A raiz do documento deve ser um objeto JSON contendo "schema_version", "exam" e "questions".',
      resolutionHint: 'Use o Prompt Mestre para gerar o formato raiz esperado.',
    });
    return {
      parsedPayload: null,
      sourceHash: computeCanonicalSourceHash(rawParsed),
      issues,
      blockingErrorCount: 1,
      warningCount: 0,
      infoCount: 0,
      questionPreviews: [],
      unknownCategories: [],
      summary: emptySummary,
    };
  }

  const rootObj = rawParsed as Record<string, unknown>;

  // Camada 1/9: chaves perigosas e campos proibidos da IA
  scanDangerousAndForbiddenKeys(rawParsed, '', issues);

  // Camada 2: versao do contrato e limite de questoes
  const rawVersion = rootObj.schema_version;
  const isV2 = rawVersion === COMPACT_V2_SCHEMA_VERSION;
  const isV1 =
    typeof rawVersion === 'string' && SUPPORTED_SCHEMA_VERSIONS.includes(rawVersion as '1.0');

  if (!isV1 && !isV2) {
    issues.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      layer: 2,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: 'schema_version',
      message: `Versão de contrato incompatível ou ausente: "${String(rawVersion ?? '')}". Versões suportadas: "${IMPORT_SCHEMA_VERSION}", "${COMPACT_V2_SCHEMA_VERSION}".`,
      resolutionHint: `Defina "schema_version": "${COMPACT_V2_SCHEMA_VERSION}" (ou "${IMPORT_SCHEMA_VERSION}") no topo do documento JSON.`,
    });
  }

  if (Array.isArray(rootObj.questions) && rootObj.questions.length > MAX_QUESTIONS_PER_BATCH) {
    issues.push({
      code: 'MAX_QUESTIONS_EXCEEDED',
      layer: 2,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: 'questions',
      message: `O JSON contém ${rootObj.questions.length} questões, acima do limite máximo de ${MAX_QUESTIONS_PER_BATCH}.`,
      resolutionHint: `Divida o conteúdo em lotes de até ${MAX_QUESTIONS_PER_BATCH} questões.`,
    });
  }

  // Camada 3: validacao estrutural Zod (roteando v1.0 vs compacto v2.0)
  let payload: ExamImportPayload;

  if (isV2) {
    const v2Result = adaptCompactV2ToExamImportPayload(rawParsed);
    issues.push(...v2Result.issues);
    if (!v2Result.payload) {
      const blockingErrorCount = issues.filter((i) => i.severity === 'ERROR').length;
      const warningCount = issues.filter((i) => i.severity === 'WARNING').length;
      const infoCount = issues.filter((i) => i.severity === 'INFO').length;
      return {
        parsedPayload: null,
        detectedSchemaVersion: '2.0',
        sourceHash: computeCanonicalSourceHash(rawParsed),
        issues,
        blockingErrorCount,
        warningCount,
        infoCount,
        questionPreviews: [],
        unknownCategories: [],
        summary: emptySummary,
      };
    }
    payload = v2Result.payload;
  } else {
    const parsedResult = examImportPayloadSchema.safeParse(rawParsed);
    if (!parsedResult.success) {
      for (const zIssue of parsedResult.error.issues) {
        const pathStr = zIssue.path.length > 0 ? zIssue.path.join('.') : '$';
        const qIdx =
          zIssue.path[0] === 'questions' && typeof zIssue.path[1] === 'number'
            ? zIssue.path[1]
            : null;
        const qNum =
          qIdx !== null && Array.isArray(rootObj.questions)
            ? typeof (rootObj.questions[qIdx] as Record<string, unknown> | undefined)
                ?.question_number === 'number'
              ? ((rootObj.questions[qIdx] as Record<string, unknown>).question_number as number)
              : null
            : null;

        issues.push({
          code: 'SCHEMA_VALIDATION_ERROR',
          layer: 3,
          severity: 'ERROR',
          questionNumber: qNum,
          fieldPath: pathStr,
          message: zIssue.message,
          resolutionHint: 'Ajuste o campo indicado para respeitar o contrato oficial v1.0 ou v2.0.',
        });
      }

      const blockingErrorCount = issues.filter((i) => i.severity === 'ERROR').length;
      const warningCount = issues.filter((i) => i.severity === 'WARNING').length;
      const infoCount = issues.filter((i) => i.severity === 'INFO').length;

      return {
        parsedPayload: null,
        sourceHash: computeCanonicalSourceHash(rawParsed),
        issues,
        blockingErrorCount,
        warningCount,
        infoCount,
        questionPreviews: [],
        unknownCategories: [],
        summary: emptySummary,
      };
    }
    payload = parsedResult.data;
  }

  const sourceHash = computeCanonicalSourceHash(payload);

  // Validacao XSS nos metadados da prova
  if (
    XSS_PATTERN.test(payload.exam.title) ||
    (payload.exam.description && XSS_PATTERN.test(payload.exam.description))
  ) {
    issues.push({
      code: 'POTENTIAL_SCRIPT_CONTENT',
      layer: 3,
      severity: 'ERROR',
      questionNumber: null,
      fieldPath: 'exam',
      message: 'Conteúdo potencialmente malicioso detectado nos metadados da prova.',
      resolutionHint: 'Remova tags de script dos metadados da prova.',
    });
  }

  // Camada 5: quantidade declarada vs importada
  if (
    payload.exam.expected_question_count != null &&
    payload.exam.expected_question_count !== payload.questions.length
  ) {
    issues.push({
      code: 'EXPECTED_COUNT_MISMATCH',
      layer: 5,
      severity: 'WARNING',
      questionNumber: null,
      fieldPath: 'exam.expected_question_count',
      message: `A prova declara ${payload.exam.expected_question_count} questões, mas o JSON contém ${payload.questions.length}.`,
      resolutionHint:
        'Verifique se alguma questão foi omitida na extração ou confirme se é uma importação parcial.',
    });
  }

  // Camada 6: duplicidades de question_number e source_id dentro do lote
  const seenNumbers = new Set<number>();
  const seenSourceIds = new Set<string>();
  const flattenedTaxonomy = collectFlattenedTaxonomy(userTaxonomyTree);

  const examVoidPolicy = payload.exam.scoring_rule?.void_policy ?? 'EXCLUDE_FROM_TOTAL';
  const questionPreviews: QuestionPreviewItem[] = [];
  const unknownMap = new Map<string, UnknownCategoryGroup>();

  let validQuestions = 0;
  let warningQuestions = 0;
  let errorQuestions = 0;
  let missingOfficialAnswerCount = 0;
  let voidQuestionsCount = 0;
  let unclassifiedCount = 0;
  let unknownCategoryQuestionsCount = 0;

  payload.questions.forEach((question, index) => {
    const qIssues = validateQuestionBusinessRules(
      question,
      index,
      payload.exam.evaluation_mode,
      examVoidPolicy,
    );

    if (seenNumbers.has(question.question_number)) {
      qIssues.push({
        code: 'DUPLICATE_QUESTION_NUMBER',
        layer: 6,
        severity: 'ERROR',
        questionNumber: question.question_number,
        fieldPath: `questions[${index}].question_number`,
        message: `Número de questão duplicado dentro do mesmo JSON: #${question.question_number}.`,
        resolutionHint: 'Cada questão deve possuir um question_number único na prova.',
      });
    }
    seenNumbers.add(question.question_number);

    if (question.source_id) {
      const normalizedSourceId = question.source_id.trim().toLowerCase();
      if (seenSourceIds.has(normalizedSourceId)) {
        qIssues.push({
          code: 'DUPLICATE_SOURCE_ID',
          layer: 6,
          severity: 'ERROR',
          questionNumber: question.question_number,
          fieldPath: `questions[${index}].source_id`,
          message: `Identificador de origem duplicado no documento: "${question.source_id}".`,
          resolutionHint: 'Garanta source_id único para cada questão ou defina como null.',
        });
      }
      seenSourceIds.add(normalizedSourceId);
    }

    // Camada 7: resolucao contra taxonomia existente do Marco 5
    const category = resolveClassificationAgainstTree(
      question.classification,
      userTaxonomyTree,
      flattenedTaxonomy,
    );

    if (category.status === 'UNCLASSIFIED') {
      unclassifiedCount += 1;
      qIssues.push({
        code: 'QUESTION_UNCLASSIFIED',
        layer: 7,
        severity: 'WARNING',
        questionNumber: question.question_number,
        fieldPath: `questions[${index}].classification`,
        message: `Questão #${question.question_number} sem classificação taxonômica.`,
        resolutionHint:
          'A questão será salva sem classificação (sem contaminar métricas por assunto).',
      });
    } else if (category.status === 'UNKNOWN' && category.rawSubject) {
      unknownCategoryQuestionsCount += 1;
      const displayPath = [category.rawSubject, ...category.rawTopicPath].join(' > ');
      qIssues.push({
        code: 'UNKNOWN_TAXONOMY_CATEGORY',
        layer: 7,
        severity: 'WARNING',
        questionNumber: question.question_number,
        fieldPath: `questions[${index}].classification`,
        message: `Categoria não localizada na sua taxonomia: "${displayPath}" (trecho ausente: "${category.missingFromLevel}").`,
        resolutionHint:
          'Resolva na pré-visualização: vincule a uma categoria existente, crie explicitamente o ramo ou deixe sem classificação.',
      });

      const existingGroup = unknownMap.get(category.pathKey);
      if (existingGroup) {
        existingGroup.questionNumbers.push(question.question_number);
      } else {
        unknownMap.set(category.pathKey, {
          pathKey: category.pathKey,
          rawSubject: category.rawSubject,
          rawTopicPath: category.rawTopicPath,
          displayPath,
          missingFromLevel: category.missingFromLevel ?? category.rawSubject,
          questionNumbers: [question.question_number],
          suggestions: category.suggestions,
        });
      }
    }

    if (question.official_answer.status === 'MISSING') missingOfficialAnswerCount += 1;
    if (question.official_answer.status === 'VOID') voidQuestionsCount += 1;

    issues.push(...qIssues);

    const hasError = qIssues.some((item) => item.severity === 'ERROR');
    const hasWarning = qIssues.some((item) => item.severity === 'WARNING');
    const validationStatus: 'VALID' | 'WARNING' | 'ERROR' = hasError
      ? 'ERROR'
      : hasWarning
        ? 'WARNING'
        : 'VALID';

    if (validationStatus === 'ERROR') errorQuestions += 1;
    else if (validationStatus === 'WARNING') warningQuestions += 1;
    else validQuestions += 1;

    questionPreviews.push({
      questionNumber: question.question_number,
      sourceId: question.source_id ?? null,
      questionType: question.question_type,
      statement: question.statement,
      optionsCount: question.question_type === 'TRUE_FALSE' ? 2 : (question.options?.length ?? 0),
      officialAnswerStatus: question.official_answer.status,
      officialAnswerValue: question.official_answer.value ?? null,
      userAnswerState: question.user_attempt?.answer_state ?? 'MISSING',
      selectedAnswer: question.user_attempt?.selected_answer ?? null,
      validationStatus,
      issues: qIssues,
      category,
    });
  });

  const blockingErrorCount = issues.filter((item) => item.severity === 'ERROR').length;
  const warningCount = issues.filter((item) => item.severity === 'WARNING').length;
  const infoCount = issues.filter((item) => item.severity === 'INFO').length;

  return {
    parsedPayload: payload,
    detectedSchemaVersion: isV2 ? '2.0' : '1.0',
    sourceHash,
    issues,
    blockingErrorCount,
    warningCount,
    infoCount,
    questionPreviews,
    unknownCategories: Array.from(unknownMap.values()),
    summary: {
      totalQuestions: payload.questions.length,
      validQuestions,
      warningQuestions,
      errorQuestions,
      missingOfficialAnswerCount,
      voidQuestionsCount,
      unclassifiedCount,
      unknownCategoryQuestionsCount,
    },
  };
}
