import { z } from 'zod';
import {
  type ExamImportPayload,
  examImportPayloadSchema,
  type ImportQuestionInput,
  type ImportValidationIssue,
} from './contract';

export const COMPACT_V2_SCHEMA_VERSION = '2.0' as const;

const compactBookletSchema = z.object({
  id: z.string().trim().min(1),
  code: z.string().trim().min(1).nullable().optional(),
  version: z.union([z.string(), z.number()]).nullable().optional(),
  expected_questions: z.number().int().positive().nullable().optional(),
});

const compactDocumentSchema = z.object({
  id: z.string().trim().min(1),
  kind: z.string().trim().min(1).default('OTHER'),
  file_name: z.string().trim().nullable().optional(),
});

const compactMaterialSchema = z.object({
  id: z.string().trim().min(1),
  type: z.string().trim().default('TEXT'),
  content: z.string().min(1),
  document_ref: z.string().trim().nullable().optional(),
  pages: z
    .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
    .nullable()
    .optional(),
  title: z.string().trim().nullable().optional(),
});

const compactTaxonomySchema = z.object({
  id: z.string().trim().min(1),
  subject: z.string().trim().min(1),
  path: z.array(z.string().trim().min(1)).default([]),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).nullable().optional(),
});

const compactAnswerSchema = z.object({
  status: z.string().trim().min(1),
  value: z.unknown().nullable().optional(),
  notes: z.string().nullable().optional(),
});

const compactQuestionSchema = z.object({
  n: z.number().int().positive(),
  booklet: z.string().trim().nullable().optional(),
  t: z.string().trim().min(1),
  s: z.string().min(1),
  a: z
    .array(z.tuple([z.string(), z.string().nullable()]))
    .nullable()
    .optional(),
  m: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  p: z
    .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
    .nullable()
    .optional(),
  c: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  g: compactAnswerSchema.default({ status: 'UNKNOWN', value: null }),
  g_history: z.array(z.record(z.string(), z.unknown())).optional(),
  u: compactAnswerSchema.default({ status: 'NOT_PROVIDED', value: null }),
  w: z.number().positive().nullable().optional(),
  r: z.union([z.string(), z.boolean(), z.null()]).optional(),
});

const compactValidationSchema = z
  .object({
    expected_questions: z.number().int().nonnegative().nullable().optional(),
    extracted_questions: z.number().int().nonnegative().nullable().optional(),
    missing_numbers: z.array(z.number().int()).default([]),
    duplicated_numbers: z.array(z.number().int()).default([]),
    unresolved_answers: z.array(z.union([z.number(), z.string()])).default([]),
    unresolved_classifications: z.array(z.union([z.number(), z.string()])).default([]),
    review_required: z
      .array(z.union([z.number(), z.string(), z.record(z.string(), z.unknown())]))
      .default([]),
  })
  .optional();

export const compactV2ImportSchema = z.object({
  schema_version: z.literal(COMPACT_V2_SCHEMA_VERSION),
  prompt_version: z.string().trim().nullable().optional(),
  exam: z.object({
    title: z.string().trim().nullable().optional(),
    institution: z.string().trim().nullable().optional(),
    contest: z.string().trim().nullable().optional(),
    board: z.string().trim().nullable().optional(),
    year: z.number().int().min(1980).max(2100).nullable().optional(),
    exam_date: z.string().trim().nullable().optional(),
    positions: z.array(z.string().trim()).nullable().optional(),
    evaluation_mode: z.string().trim().nullable().optional(),
    scoring: z
      .object({
        correct: z.number().nonnegative().default(1),
        wrong: z.number().default(0),
        blank: z.number().default(0),
        void_policy: z.string().trim().default('EXCLUDE_FROM_TOTAL'),
        allow_negative: z.boolean().default(true),
        weight_rules: z
          .array(
            z.object({
              from: z.number().int().positive(),
              to: z.number().int().positive(),
              weight: z.number().positive(),
              label: z.string().trim().optional(),
            }),
          )
          .optional(),
      })
      .optional(),
  }),
  booklets: z.array(compactBookletSchema).default([]),
  documents: z.array(compactDocumentSchema).default([]),
  materials: z.array(compactMaterialSchema).default([]),
  taxonomies: z.array(compactTaxonomySchema).default([]),
  questions: z.array(compactQuestionSchema).min(1).max(300),
  validation: compactValidationSchema,
});

export type CompactV2ImportPayload = z.infer<typeof compactV2ImportSchema>;

function normalizeVoidPolicy(
  raw: string | undefined,
): 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS' {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'AWARD_ALL' || upper === 'AWARD_TO_ALL') return 'AWARD_ALL';
  if (upper === 'CUSTOM_POINTS') return 'CUSTOM_POINTS';
  return 'EXCLUDE_FROM_TOTAL';
}

function normalizeAnswerToken(val: unknown, isTrueFalse: boolean): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'string') {
    const t = val.trim().toUpperCase();
    if (!t) return null;
    if (isTrueFalse) {
      if (t === 'C' || t === 'CERTO') return 'TRUE';
      if (t === 'E' || t === 'ERRADO') return 'FALSE';
    }
    return t;
  }
  return String(val);
}

function clampStr(raw: string | null | undefined, maxLen: number): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen).trim() : trimmed;
}

function formatPages(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = Array.isArray(raw) ? raw.map(String).join(', ') : String(raw);
  return clampStr(s, 60);
}

export interface CompactV2AdapterResult {
  payload: ExamImportPayload | null;
  issues: ImportValidationIssue[];
  stats: {
    materialsCount: number;
    taxonomiesCount: number;
    bookletsCount: number;
    documentsCount: number;
    lowConfidenceCount: number;
    reviewRequiredCount: number;
    unresolvedAnswersCount: number;
    byQuestionType: Record<string, number>;
  };
}

/**
 * Converte o contrato compacto JSON v2.0 para o modelo de dominio interno (ExamImportPayload),
 * preservando materiais compartilhados, referencias de caderno/documento, taxonomia e alertas.
 */
export function adaptCompactV2ToExamImportPayload(rawObj: unknown): CompactV2AdapterResult {
  const issues: ImportValidationIssue[] = [];
  const parsed = compactV2ImportSchema.safeParse(rawObj);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        code: 'V2_SCHEMA_ERROR',
        layer: 3,
        severity: 'ERROR',
        questionNumber: null,
        fieldPath: issue.path.join('.'),
        message: `Erro no JSON v2.0 em "${issue.path.join('.') || 'raiz'}": ${issue.message}`,
        resolutionHint: 'Verifique a estrutura do contrato JSON v2.0 e tente novamente.',
      });
    }
    return {
      payload: null,
      issues,
      stats: {
        materialsCount: 0,
        taxonomiesCount: 0,
        bookletsCount: 0,
        documentsCount: 0,
        lowConfidenceCount: 0,
        reviewRequiredCount: 0,
        unresolvedAnswersCount: 0,
        byQuestionType: {},
      },
    };
  }

  const data = parsed.data;
  const docIds = new Set(data.documents.map((d) => d.id));
  const bookletIds = new Set(data.booklets.map((b) => b.id));
  const materialMap = new Map(data.materials.map((m) => [m.id, m]));
  const taxonomyMap = new Map(data.taxonomies.map((t) => [t.id, t]));

  for (const mat of data.materials) {
    if (mat.document_ref && docIds.size > 0 && !docIds.has(mat.document_ref)) {
      issues.push({
        code: 'UNKNOWN_DOCUMENT_REF',
        layer: 4,
        severity: 'ERROR',
        questionNumber: null,
        fieldPath: `materials.${mat.id}.document_ref`,
        message: `Material "${mat.id}" referencia documento inexistente "${mat.document_ref}".`,
        resolutionHint: 'Inclua o documento em "documents" ou corrija "document_ref".',
      });
    }
  }

  const byQuestionType: Record<string, number> = {};
  let lowConfidenceCount = 0;
  let reviewRequiredCount = data.validation?.review_required.length ?? 0;
  const unresolvedAnswersCount = data.validation?.unresolved_answers.length ?? 0;

  const adaptedQuestions: ImportQuestionInput[] = data.questions.map((q) => {
    const rawType = q.t.trim().toUpperCase();
    byQuestionType[rawType] = (byQuestionType[rawType] ?? 0) + 1;

    if (q.booklet && bookletIds.size > 0 && !bookletIds.has(q.booklet)) {
      issues.push({
        code: 'UNKNOWN_BOOKLET_REF',
        layer: 4,
        severity: 'ERROR',
        questionNumber: q.n,
        fieldPath: `questions[${q.n}].booklet`,
        message: `Questão #${q.n} referencia caderno inexistente "${q.booklet}".`,
        resolutionHint: 'Inclua o caderno em "booklets" ou corrija a referência.',
      });
    }

    const materialTexts: string[] = [];
    for (const matId of q.m) {
      const mat = materialMap.get(matId);
      if (!mat) {
        issues.push({
          code: 'UNKNOWN_MATERIAL_REF',
          layer: 4,
          severity: 'ERROR',
          questionNumber: q.n,
          fieldPath: `questions[${q.n}].m`,
          message: `Questão #${q.n} referencia material compartilhado inexistente "${matId}".`,
          resolutionHint: 'Inclua o material em "materials" ou remova a referência.',
        });
      } else {
        materialTexts.push(mat.title ? `[${mat.title}]\n${mat.content}` : mat.content);
      }
    }

    for (const taxId of q.c) {
      if (!taxonomyMap.has(taxId)) {
        issues.push({
          code: 'UNKNOWN_TAXONOMY_REF',
          layer: 4,
          severity: 'ERROR',
          questionNumber: q.n,
          fieldPath: `questions[${q.n}].c`,
          message: `Questão #${q.n} referencia taxonomia inexistente "${taxId}".`,
          resolutionHint: 'Inclua a taxonomia em "taxonomies" ou corrija o identificador.',
        });
      }
    }

    const primaryTax = q.c.length > 0 ? taxonomyMap.get(q.c[0]!) : undefined;
    if (primaryTax?.confidence === 'LOW') {
      lowConfidenceCount += 1;
      issues.push({
        code: 'LOW_CLASSIFICATION_CONFIDENCE',
        layer: 8,
        severity: 'INFO',
        questionNumber: q.n,
        fieldPath: `questions[${q.n}].c`,
        message: `Questão #${q.n} possui classificação com baixa confiança.`,
        resolutionHint: 'Você pode revisar a matéria/assunto após a importação.',
      });
    }

    // Mapeia tipo para o pipeline atual preservando o tipo original em notas
    const mappedType: 'TRUE_FALSE' | 'MULTIPLE_CHOICE' =
      rawType === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE';

    const mappedOptions =
      mappedType === 'MULTIPLE_CHOICE' && q.a
        ? q.a.slice(0, 10).map(([key, text]) => ({
            key: key.trim().toUpperCase().slice(0, 16),
            text: clampStr(text ?? null, 4000),
          }))
        : undefined;

    if (
      (rawType === 'SINGLE_CHOICE' || rawType === 'MULTIPLE_CHOICE') &&
      (!mappedOptions || mappedOptions.length < 2)
    ) {
      issues.push({
        code: 'MISSING_OPTIONS',
        layer: 9,
        severity: 'ERROR',
        questionNumber: q.n,
        fieldPath: `questions[${q.n}].a`,
        message: `Questão #${q.n} (${rawType}) exige pelo menos 2 alternativas em "a".`,
        resolutionHint: 'Informe as alternativas no formato [["A", "texto"], ...].',
      });
    }

    // Gabarito oficial
    const isTrueFalse = mappedType === 'TRUE_FALSE';
    const gStatus = q.g.status.trim().toUpperCase();
    const gVal = normalizeAnswerToken(q.g.value, isTrueFalse);
    let officialAnswer: ImportQuestionInput['official_answer'];
    if (gStatus === 'VOID') {
      officialAnswer = { status: 'VOID', value: null, notes: q.g.notes ?? null };
    } else if (
      (gStatus === 'FINAL' ||
        gStatus === 'VALID' ||
        gStatus === 'CONFIRMED' ||
        gStatus === 'DEFINED' ||
        gStatus === 'PROVISIONAL') &&
      gVal !== null
    ) {
      officialAnswer = {
        status: 'DEFINED',
        value: gVal,
        notes:
          gStatus === 'PROVISIONAL' ? (q.g.notes ?? 'Gabarito preliminar') : (q.g.notes ?? null),
      };
    } else if (gStatus === 'REVIEW_REQUIRED') {
      officialAnswer = { status: 'REVIEW_REQUIRED', value: gVal, notes: q.g.notes ?? null };
      reviewRequiredCount += 1;
    } else {
      officialAnswer = {
        status: 'MISSING',
        value: null,
        notes: q.g.notes ?? `Status v2: ${gStatus}`,
      };
    }

    // Resposta do usuario
    const uStatus = q.u.status.trim().toUpperCase();
    const uVal = normalizeAnswerToken(q.u.value, isTrueFalse);
    let userAttempt: ImportQuestionInput['user_attempt'];
    if (uStatus === 'ANSWERED' && uVal !== null) {
      userAttempt = { answer_state: 'ANSWERED', selected_answer: uVal };
    } else if (uStatus === 'BLANK') {
      userAttempt = { answer_state: 'BLANK', selected_answer: null };
    } else {
      userAttempt = { answer_state: 'MISSING', selected_answer: null };
    }

    const reviewText =
      typeof q.r === 'string' && q.r.trim().length > 0
        ? q.r.trim()
        : q.r === true
          ? 'Marcada para revisão no JSON v2.0.'
          : null;

    const ruleWeightMatch = data.exam.scoring?.weight_rules?.find(
      (r) => q.n >= r.from && q.n <= r.to && r.weight > 0,
    );
    const effectiveWeight = q.w ?? ruleWeightMatch?.weight ?? 1;

    const rawCompContent = materialTexts.length > 0 ? materialTexts.join('\n\n---\n\n') : null;
    const safeOfficialAnswer = {
      ...officialAnswer,
      notes: clampStr(officialAnswer.notes, 500),
    };

    return {
      question_number: q.n,
      source_id: q.booklet ? clampStr(`${q.booklet}-Q${q.n}`, 80) : null,
      page_reference: formatPages(q.p),
      question_type: mappedType,
      statement: clampStr(q.s, 15_000) ?? q.s.slice(0, 15_000),
      complementary_content: clampStr(rawCompContent, 10_000),
      options: mappedOptions,
      has_images: q.m.some((id) => materialMap.get(id)?.type.toUpperCase() === 'IMAGE_DESCRIPTION'),
      image_notes: null,
      weight: effectiveWeight,
      void_custom_points: null,
      official_answer: safeOfficialAnswer,
      user_attempt: userAttempt,
      classification: primaryTax
        ? {
            subject: clampStr(primaryTax.subject, 120),
            topic_path: primaryTax.path
              .map((seg) => clampStr(seg, 120))
              .filter((seg): seg is string => Boolean(seg))
              .slice(0, 20),
            confidence: primaryTax.confidence ?? 'HIGH',
            notes: null,
          }
        : null,
      comment: rawType !== mappedType ? clampStr(`Formato original v2.0: ${rawType}`, 5000) : null,
      uncertainty: clampStr(reviewText, 500),
    };
  });

  if (issues.some((i) => i.severity === 'ERROR')) {
    return {
      payload: null,
      issues,
      stats: {
        materialsCount: data.materials.length,
        taxonomiesCount: data.taxonomies.length,
        bookletsCount: data.booklets.length,
        documentsCount: data.documents.length,
        lowConfidenceCount,
        reviewRequiredCount,
        unresolvedAnswersCount,
        byQuestionType,
      },
    };
  }

  const evalModeRaw = (data.exam.evaluation_mode ?? '').trim().toUpperCase();
  const evaluationMode: 'TRUE_FALSE' | 'MULTIPLE_CHOICE' | 'MIXED' =
    evalModeRaw === 'TRUE_FALSE'
      ? 'TRUE_FALSE'
      : evalModeRaw === 'MULTIPLE_CHOICE' || evalModeRaw === 'SINGLE_CHOICE'
        ? 'MULTIPLE_CHOICE'
        : 'MIXED';

  const resolvedTitle =
    clampStr(data.exam.title, 200) ||
    clampStr(data.exam.contest, 200) ||
    clampStr(data.exam.institution, 200) ||
    'Prova importada';

  const rawDate = data.exam.exam_date?.trim() ?? null;
  const safeTakenAt = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;

  const normalizedPayload: ExamImportPayload = {
    schema_version: '1.0',
    prompt_version: data.prompt_version ?? '2.0.1',
    exam: {
      title: resolvedTitle.length >= 2 ? resolvedTitle : 'Prova importada',
      contest: clampStr(data.exam.contest, 160),
      institution: clampStr(data.exam.institution, 160),
      board: clampStr(data.exam.board, 120),
      year: data.exam.year ?? null,
      taken_at: safeTakenAt,
      origin_type: 'OFFICIAL_CONTEST',
      evaluation_mode: evaluationMode,
      expected_question_count:
        data.validation?.expected_questions ??
        data.booklets[0]?.expected_questions ??
        data.questions.length,
      description: data.exam.positions?.length
        ? clampStr(`Cargo(s): ${data.exam.positions.join(', ')}`, 2000)
        : null,
      scoring_rule: {
        points_per_correct: data.exam.scoring?.correct ?? 1,
        points_per_wrong: data.exam.scoring?.wrong ?? 0,
        points_per_blank: data.exam.scoring?.blank ?? 0,
        void_policy: normalizeVoidPolicy(data.exam.scoring?.void_policy),
        allow_negative_score: data.exam.scoring?.allow_negative ?? true,
      },
    },
    questions: adaptedQuestions,
  };

  // Garante simetria 100% entre previewImport (v2.0) e commitImport (v1.0)
  const v1SchemaCheck = examImportPayloadSchema.safeParse(normalizedPayload);
  if (!v1SchemaCheck.success) {
    for (const zIssue of v1SchemaCheck.error.issues) {
      const pathStr = zIssue.path.length > 0 ? zIssue.path.join('.') : '$';
      const qIdx =
        zIssue.path[0] === 'questions' && typeof zIssue.path[1] === 'number'
          ? zIssue.path[1]
          : null;
      const qNum =
        qIdx !== null ? (normalizedPayload.questions[qIdx]?.question_number ?? null) : null;
      issues.push({
        code: 'SCHEMA_VALIDATION_ERROR',
        layer: 3,
        severity: 'ERROR',
        questionNumber: qNum,
        fieldPath: pathStr,
        message: `${pathStr}: ${zIssue.message}`,
        resolutionHint: 'Corrija o campo indicado na revisão antes de confirmar.',
      });
    }
    return {
      payload: null,
      issues,
      stats: {
        materialsCount: data.materials.length,
        taxonomiesCount: data.taxonomies.length,
        bookletsCount: data.booklets.length,
        documentsCount: data.documents.length,
        lowConfidenceCount,
        reviewRequiredCount,
        unresolvedAnswersCount,
        byQuestionType,
      },
    };
  }

  if (data.validation?.unresolved_answers.length) {
    issues.push({
      code: 'V2_UNRESOLVED_ANSWERS',
      layer: 9,
      severity: 'WARNING',
      questionNumber: null,
      fieldPath: 'validation.unresolved_answers',
      message: `${data.validation.unresolved_answers.length} resposta(s) marcada(s) como pendente(s) para revisão.`,
      resolutionHint: 'Você poderá revisar e preencher essas respostas após importar.',
    });
  }

  if (data.validation?.review_required.length) {
    issues.push({
      code: 'V2_REVIEW_REQUIRED',
      layer: 9,
      severity: 'INFO',
      questionNumber: null,
      fieldPath: 'validation.review_required',
      message: `${data.validation.review_required.length} item(ns) sinalizado(s) para revisão na conferência.`,
      resolutionHint: 'Confira os avisos antes ou depois de importar.',
    });
  }

  return {
    payload: normalizedPayload,
    issues,
    stats: {
      materialsCount: data.materials.length,
      taxonomiesCount: data.taxonomies.length,
      bookletsCount: data.booklets.length,
      documentsCount: data.documents.length,
      lowConfidenceCount,
      reviewRequiredCount,
      unresolvedAnswersCount,
      byQuestionType,
    },
  };
}
