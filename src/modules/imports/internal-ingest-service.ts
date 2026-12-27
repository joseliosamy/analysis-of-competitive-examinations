import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { normalizeQuestionAnswer } from '@/modules/assessment/engine';
import { buildQuestionFingerprint } from '@/modules/questions/fingerprint';
import { normalizeTaxonomyLabel } from '@/modules/taxonomy/normalize';
import type { AppDatabase } from '@/server/db';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  examQuestions,
  exams,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbBooklets,
  qbMaterials,
  qbQuestionMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  subjects,
  topicNodes,
  users,
  type DifficultyLevel,
  type ExtendedQuestionType,
  type FilterCatalogCategory,
  type QuestionOptionItem,
} from '@/server/db/schema';
import {
  loadAllFilterCatalogItems,
  seedCoreContestSubjects,
} from '@/server/db/seeds/filter-catalog';

const SYSTEM_INGESTOR_EMAIL = 'system-ingestor@concurso-analytics.local';
const SYSTEM_INGESTOR_NAME = 'Sistema Ingestor GitOps';

const DIFFICULTY_ENUM = ['VERY_EASY', 'EASY', 'MEDIUM', 'HARD', 'VERY_HARD'] as const;
const SPHERE_ENUM = ['FEDERAL', 'ESTADUAL', 'MUNICIPAL'] as const;
const VALID_MATERIAL_TYPES = new Set([
  'TEXT',
  'HYPOTHETICAL',
  'INSTRUCTION',
  'TABLE',
  'IMAGE_REF',
  'FORMULA',
  'OTHER',
]);
const VALID_EXTENDED_TYPES = new Set<string>([
  'TRUE_FALSE',
  'SINGLE_CHOICE',
  'MULTIPLE_SELECT',
  'NUMERIC',
  'DISCURSIVE',
  'MATCHING',
  'ORDERING',
  'FILL_IN',
  'OTHER',
]);

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizeMaterialType(raw: string | undefined): string {
  const upper = (raw ?? 'TEXT').trim().toUpperCase();
  if (upper === 'CASE') return 'HYPOTHETICAL';
  return VALID_MATERIAL_TYPES.has(upper) ? upper : 'TEXT';
}

function isChoiceType(rawType: string): boolean {
  const upper = rawType.trim().toUpperCase();
  return upper === 'SINGLE_CHOICE' || upper === 'MULTIPLE_CHOICE';
}

function mapQbQuestionType(rawType: string): ExtendedQuestionType {
  const upper = rawType.trim().toUpperCase();
  if (upper === 'MULTIPLE_CHOICE') return 'SINGLE_CHOICE';
  if (VALID_EXTENDED_TYPES.has(upper)) return upper as ExtendedQuestionType;
  return 'SINGLE_CHOICE';
}

function mapLegacyQuestionType(qbType: ExtendedQuestionType): 'TRUE_FALSE' | 'MULTIPLE_CHOICE' {
  return qbType === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE';
}

function normalizeAnswerValue(raw: unknown, isTrueFalse: boolean): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE';
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed) return null;
    if (isTrueFalse) {
      if (trimmed === 'C' || trimmed === 'CERTO' || trimmed === 'TRUE' || trimmed === 'V') {
        return 'TRUE';
      }
      if (trimmed === 'E' || trimmed === 'ERRADO' || trimmed === 'FALSE' || trimmed === 'F') {
        return 'FALSE';
      }
    }
    return trimmed;
  }
  return String(raw).trim() || null;
}

function normalizeOptionsList(
  raw: Array<[string, string | null] | { key: string; text: string | null }> | null | undefined,
): Array<[string, string | null]> | null {
  if (!raw || raw.length === 0) return null;
  const out: Array<[string, string | null]> = [];
  for (const item of raw) {
    if (Array.isArray(item)) {
      const key = item[0].trim().toUpperCase();
      const text = item[1] === null ? null : item[1].trim();
      out.push([key, text || null]);
    } else {
      const key = item.key.trim().toUpperCase();
      const text = item.text === null ? null : item.text.trim();
      out.push([key, text || null]);
    }
  }
  return out.length > 0 ? out : null;
}

function toLegacyOptions(
  options: Array<[string, string | null]> | null,
): QuestionOptionItem[] | null {
  if (!options) return null;
  return options.map(([key, text]) => ({ key, text }));
}

function parseTakenAtDate(examDate: string | null | undefined, year: number | null | undefined): string {
  if (examDate && /^\d{4}-\d{2}-\d{2}$/.test(examDate.trim())) {
    return examDate.trim();
  }
  if (year && year >= 1980 && year <= 2100) {
    return `${year}-01-01`;
  }
  return new Date().toISOString().slice(0, 10);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readStringField(obj: Record<string, unknown> | null, key: string): string | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function readBoolField(obj: Record<string, unknown> | null, key: string): boolean | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === 'boolean' ? val : null;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Erros e schemas
// ---------------------------------------------------------------------------

export interface InternalIngestIssue {
  field: string;
  message: string;
  question_number?: number | null;
}

export class InternalIngestValidationError extends Error {
  readonly details: InternalIngestIssue[];

  constructor(message: string, details: InternalIngestIssue[]) {
    super(message);
    this.name = 'InternalIngestValidationError';
    this.details = details;
  }
}

const rawMaterialSchema = z.object({
  id: z.string().trim().min(1).optional(),
  key: z.string().trim().min(1).optional(),
  type: z.string().trim().default('TEXT'),
  content: z.string().min(1),
  document_ref: z.string().trim().nullable().optional(),
  pages: z
    .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
    .nullable()
    .optional(),
  title: z.string().trim().nullable().optional(),
});

const rawTaxonomySchema = z.object({
  id: z.string().trim().min(1),
  subject: z.string().trim().min(1),
  path: z.array(z.string().trim().min(1)).default([]),
  canonical_subject_id: z.string().uuid().nullable().optional(),
  canonical_topic_node_id: z.string().uuid().nullable().optional(),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).nullable().optional(),
});

const rawAnswerObjSchema = z.object({
  status: z.string().trim().min(1),
  value: z.unknown().nullable().optional(),
  notes: z.string().nullable().optional(),
});

const rawOptionItemSchema = z.union([
  z.tuple([z.string().trim().min(1), z.string().nullable()]),
  z.object({
    key: z.string().trim().min(1),
    text: z.string().nullable(),
  }),
]);

const rawQuestionSchema = z.object({
  // Compact v2 fields
  n: z.number().int().positive().optional(),
  t: z.string().trim().min(1).optional(),
  s: z.string().min(1).optional(),
  a: z.array(rawOptionItemSchema).nullable().optional(),
  m: z.array(z.string().trim().min(1)).nullable().optional(),
  p: z
    .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
    .nullable()
    .optional(),
  c: z.array(z.string().trim().min(1)).nullable().optional(),
  g: rawAnswerObjSchema.optional(),
  u: rawAnswerObjSchema.optional(),
  w: z.number().positive().nullable().optional(),
  r: z.union([z.string(), z.boolean(), z.null()]).optional(),
  booklet: z.string().trim().nullable().optional(),

  // Explicit editorial fields
  question_number: z.number().int().positive().optional(),
  question_type: z.string().trim().min(1).optional(),
  stem: z.string().min(1).optional(),
  options: z.array(rawOptionItemSchema).nullable().optional(),
  shared_material_key: z.string().trim().min(1).nullable().optional(),
  shared_material_keys: z.array(z.string().trim().min(1)).nullable().optional(),
  official_answer: z.union([z.string(), z.boolean(), z.null()]).optional(),
  is_annulled: z.boolean().optional(),
  is_outdated: z.boolean().optional(),
  difficulty_level: z.enum(DIFFICULTY_ENUM).nullable().optional(),
  canonical_subject_id: z.string().uuid().nullable().optional(),
  canonical_topic_node_id: z.string().uuid().nullable().optional(),
  question_fingerprint: z.string().trim().min(8).max(64).nullable().optional(),
});

export const internalIngestV2Schema = z.object({
  schema_version: z.literal('2.0'),
  prompt_version: z.string().trim().nullable().optional(),
  exam: z.object({
    exam_key: z.string().trim().min(2).max(200),
    title: z.string().trim().nullable().optional(),
    institution: z.string().trim().nullable().optional(),
    contest: z.string().trim().nullable().optional(),
    board: z.string().trim().nullable().optional(),
    year: z.number().int().min(1980).max(2100).nullable().optional(),
    exam_date: z.string().trim().nullable().optional(),
    positions: z.array(z.string().trim()).nullable().optional(),
    position: z.string().trim().nullable().optional(),
    evaluation_mode: z.string().trim().nullable().optional(),
    area_slug: z.string().trim().nullable().optional(),
    education_level: z.string().trim().nullable().optional(),
    degree_slug: z.string().trim().nullable().optional(),
    sphere: z.enum(SPHERE_ENUM).nullable().optional(),
    state_uf: z.string().trim().length(2).nullable().optional(),
    municipality: z.string().trim().nullable().optional(),
    source_url: z.string().trim().nullable().optional(),
    collected_at: z.string().trim().nullable().optional(),
    source_hash: z.string().trim().nullable().optional(),
    scoring: z
      .object({
        correct: z.number().nonnegative().default(1),
        wrong: z.number().default(0),
        blank: z.number().default(0),
        void_policy: z.string().trim().default('EXCLUDE_FROM_TOTAL'),
        allow_negative: z.boolean().default(true),
      })
      .optional(),
  }),
  booklets: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        code: z.string().trim().min(1).nullable().optional(),
        version: z.union([z.string(), z.number()]).nullable().optional(),
        expected_questions: z.number().int().positive().nullable().optional(),
      }),
    )
    .default([]),
  documents: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        kind: z.string().trim().min(1).default('OTHER'),
        file_name: z.string().trim().nullable().optional(),
      }),
    )
    .default([]),
  materials: z.array(rawMaterialSchema).default([]),
  shared_materials: z.array(rawMaterialSchema).default([]),
  taxonomies: z.array(rawTaxonomySchema).default([]),
  questions: z.array(rawQuestionSchema).min(1).max(300),
  provenance: z
    .object({
      quarantined_media_numbers: z.array(z.number().int().positive()).default([]),
      ocr_applied: z.boolean().default(false),
      ocr_provider: z.string().trim().nullable().optional(),
      source_sha256: z.string().trim().nullable().optional(),
      answer_key_sha256: z.string().trim().nullable().optional(),
      board_detected: z.string().trim().nullable().optional(),
      pairing_confidence: z.number().nullable().optional(),
      extracted_at: z.string().trim().nullable().optional(),
    })
    .optional(),
});

// ---------------------------------------------------------------------------
// Catalog Snapshot (GET /api/internal/catalog-snapshot)
// ---------------------------------------------------------------------------

export interface CatalogSnapshotResponse {
  canonical_subjects: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  canonical_topic_nodes: Array<{
    id: string;
    subject_id: string;
    parent_id: string | null;
    name: string;
    slug: string;
    depth: number;
    path: string[];
  }>;
  filter_catalog_items: Record<
    FilterCatalogCategory,
    Array<{
      id: string;
      parent_id: string | null;
      name: string;
      slug: string;
      is_folder: boolean;
      sort_order: number;
    }>
  >;
  existing_fingerprints: Record<
    string,
    {
      canonical_subject_id: string | null;
      canonical_topic_node_id: string | null;
    }
  >;
  generated_at: string;
}

export async function buildCatalogSnapshot(db: AppDatabase): Promise<CatalogSnapshotResponse> {
  const filterItems = await loadAllFilterCatalogItems(db);
  const existingSubjs = await db
    .select({ id: canonicalSubjects.id })
    .from(canonicalSubjects)
    .limit(1);
  if (existingSubjs.length === 0) {
    await seedCoreContestSubjects(db);
  }

  const [subjectRows, topicRows, qbRows, occClassRows] = await Promise.all([
    db
      .select({
        id: canonicalSubjects.id,
        name: canonicalSubjects.name,
        normalizedName: canonicalSubjects.normalizedName,
      })
      .from(canonicalSubjects)
      .orderBy(asc(canonicalSubjects.name)),
    db
      .select({
        id: canonicalTopicNodes.id,
        subjectId: canonicalTopicNodes.subjectId,
        parentId: canonicalTopicNodes.parentId,
        name: canonicalTopicNodes.name,
        normalizedName: canonicalTopicNodes.normalizedName,
      })
      .from(canonicalTopicNodes)
      .orderBy(asc(canonicalTopicNodes.name)),
    db
      .select({
        id: qbQuestions.id,
        statement: qbQuestions.statement,
        board: qbQuestions.board,
        examYear: qbQuestions.examYear,
        complementaryJson: qbQuestions.complementaryJson,
      })
      .from(qbQuestions),
    db
      .select({
        questionId: qbQuestionOccurrences.questionId,
        subjectNormalized: subjects.normalizedName,
        topicNormalized: topicNodes.normalizedName,
      })
      .from(qbQuestionOccurrences)
      .innerJoin(
        questionClassifications,
        and(
          eq(questionClassifications.examQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          eq(questionClassifications.isPrimary, true),
        ),
      )
      .innerJoin(subjects, eq(subjects.id, questionClassifications.subjectId))
      .leftJoin(topicNodes, eq(topicNodes.id, questionClassifications.topicNodeId)),
  ]);

  // Calcula depth e path para cada canonical_topic_node em memoria
  const topicById = new Map(topicRows.map((t) => [t.id, t]));
  const topicMetaMemo = new Map<string, { depth: number; path: string[] }>();

  const computeTopicMeta = (nodeId: string, visiting = new Set<string>()): { depth: number; path: string[] } => {
    const cached = topicMetaMemo.get(nodeId);
    if (cached) return cached;
    const node = topicById.get(nodeId);
    if (!node || visiting.has(nodeId)) {
      return { depth: 0, path: [] };
    }
    visiting.add(nodeId);
    if (!node.parentId) {
      const res = { depth: 0, path: [node.name] };
      topicMetaMemo.set(nodeId, res);
      return res;
    }
    const parentMeta = computeTopicMeta(node.parentId, visiting);
    const res = {
      depth: parentMeta.depth + 1,
      path: [...parentMeta.path, node.name],
    };
    topicMetaMemo.set(nodeId, res);
    return res;
  };

  const canonicalSubjectIdByNorm = new Map(
    subjectRows.map((s) => [s.normalizedName, s.id]),
  );
  const canonicalTopicIdBySubjectAndNorm = new Map(
    topicRows.map((t) => [`${t.subjectId}::${t.normalizedName}`, t.id]),
  );

  // Fallback map de classificacao legada para questoes ainda sem IDs canonicos no complementaryJson
  const fallbackTaxonomyByQuestionId = new Map<
    string,
    { canonical_subject_id: string | null; canonical_topic_node_id: string | null }
  >();
  for (const row of occClassRows) {
    if (fallbackTaxonomyByQuestionId.has(row.questionId)) continue;
    const cSubjId = canonicalSubjectIdByNorm.get(row.subjectNormalized) ?? null;
    const cTopicId =
      cSubjId && row.topicNormalized
        ? (canonicalTopicIdBySubjectAndNorm.get(`${cSubjId}::${row.topicNormalized}`) ?? null)
        : null;
    if (cSubjId || cTopicId) {
      fallbackTaxonomyByQuestionId.set(row.questionId, {
        canonical_subject_id: cSubjId,
        canonical_topic_node_id: cTopicId,
      });
    }
  }

  const existingFingerprints: CatalogSnapshotResponse['existing_fingerprints'] = {};
  for (const q of qbRows) {
    const comp = isPlainRecord(q.complementaryJson) ? q.complementaryJson : null;
    const fp =
      readStringField(comp, 'question_fingerprint') ??
      buildQuestionFingerprint({
        stem: q.statement,
        board: q.board,
        year: q.examYear,
      });
    const compSubjId = readStringField(comp, 'canonical_subject_id');
    const compTopicId = readStringField(comp, 'canonical_topic_node_id');
    const fallback = fallbackTaxonomyByQuestionId.get(q.id);
    const resolvedSubjId = compSubjId ?? fallback?.canonical_subject_id ?? null;
    const resolvedTopicId = compTopicId ?? fallback?.canonical_topic_node_id ?? null;

    const existing = existingFingerprints[fp];
    if (!existing || (!existing.canonical_subject_id && resolvedSubjId)) {
      existingFingerprints[fp] = {
        canonical_subject_id: resolvedSubjId,
        canonical_topic_node_id: resolvedTopicId,
      };
    }
  }

  const groupedFilters: CatalogSnapshotResponse['filter_catalog_items'] = {
    AREA: [],
    EDUCATION: [],
    DEGREE: [],
    REGION: [],
    BOARD: [],
  };
  for (const item of filterItems) {
    const cat = item.category as FilterCatalogCategory;
    if (cat in groupedFilters) {
      groupedFilters[cat].push({
        id: item.id,
        parent_id: item.parentId,
        name: item.name,
        slug: item.slug,
        is_folder: item.isFolder,
        sort_order: item.sortOrder,
      });
    }
  }

  return {
    canonical_subjects: subjectRows.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.normalizedName,
    })),
    canonical_topic_nodes: topicRows.map((t) => {
      const meta = computeTopicMeta(t.id);
      return {
        id: t.id,
        subject_id: t.subjectId,
        parent_id: t.parentId,
        name: t.name,
        slug: t.normalizedName,
        depth: meta.depth,
        path: meta.path,
      };
    }),
    filter_catalog_items: groupedFilters,
    existing_fingerprints: existingFingerprints,
    generated_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Idempotent Ingestion (POST /api/internal/ingest-v2)
// ---------------------------------------------------------------------------

interface NormalizedMaterialInput {
  key: string;
  materialType: string;
  title: string | null;
  content: string;
  contentHash: string;
  pageRange: string | null;
}

interface NormalizedQuestionInput {
  questionNumber: number;
  rawType: string;
  qbQuestionType: ExtendedQuestionType;
  legacyQuestionType: 'TRUE_FALSE' | 'MULTIPLE_CHOICE';
  stem: string;
  options: Array<[string, string | null]> | null;
  materialKeys: string[];
  pageReference: string | null;
  officialAnswer: string | null;
  isAnnulled: boolean;
  isOutdated: boolean;
  difficultyLevel: DifficultyLevel | null;
  canonicalSubjectId: string | null;
  canonicalTopicNodeId: string | null;
  questionFingerprint: string;
  weight: number;
}

export interface IngestExamV2Result {
  exam_id: string;
  inserted_questions: number;
  updated_questions: number;
  skipped_questions: number;
  duration_ms: number;
  created: boolean;
}

function formatPagesValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = Array.isArray(raw) ? raw.map(String).join(', ') : String(raw);
  const trimmed = s.trim();
  return trimmed ? trimmed.slice(0, 80) : null;
}

function normalizeAndValidatePayload(rawPayload: unknown) {
  const parsed = internalIngestV2Schema.safeParse(rawPayload);
  if (!parsed.success) {
    const details: InternalIngestIssue[] = parsed.error.issues.map((issue) => ({
      field: issue.path.join('.') || '$',
      message: issue.message,
    }));
    throw new InternalIngestValidationError('Payload JSON v2.0 inválido.', details);
  }

  const data = parsed.data;
  const issues: InternalIngestIssue[] = [];

  // Materiais (unifica `materials` e `shared_materials`)
  const materialsByKey = new Map<string, NormalizedMaterialInput>();
  for (const rawMat of [...data.materials, ...data.shared_materials]) {
    const key = (rawMat.key ?? rawMat.id ?? '').trim();
    if (!key) {
      issues.push({
        field: 'materials',
        message: 'Material compartilhado exige "id" ou "key".',
      });
      continue;
    }
    const content = rawMat.content.trim();
    materialsByKey.set(key, {
      key,
      materialType: normalizeMaterialType(rawMat.type),
      title: rawMat.title?.trim() ?? null,
      content,
      contentHash: sha256Hex(content),
      pageRange: formatPagesValue(rawMat.pages),
    });
  }

  const taxonomyById = new Map(data.taxonomies.map((t) => [t.id, t]));
  const seenNumbers = new Set<number>();
  const normalizedQuestions: NormalizedQuestionInput[] = [];

  for (let idx = 0; idx < data.questions.length; idx += 1) {
    const q = data.questions[idx]!;
    const questionNumber = q.question_number ?? q.n;
    const rawType = (q.question_type ?? q.t ?? '').trim().toUpperCase();
    const stem = (q.stem ?? q.s ?? '').trim();

    if (!questionNumber || questionNumber <= 0) {
      issues.push({
        field: `questions[${idx}].question_number`,
        message: 'Número da questão obrigatório e positivo.',
      });
      continue;
    }
    if (seenNumbers.has(questionNumber)) {
      issues.push({
        field: `questions[${idx}].question_number`,
        question_number: questionNumber,
        message: `Número de questão duplicado: ${questionNumber}.`,
      });
      continue;
    }
    seenNumbers.add(questionNumber);

    if (!rawType) {
      issues.push({
        field: `questions[${idx}].question_type`,
        question_number: questionNumber,
        message: `Questão #${questionNumber} sem tipo definido.`,
      });
      continue;
    }
    if (!stem) {
      issues.push({
        field: `questions[${idx}].stem`,
        question_number: questionNumber,
        message: `Questão #${questionNumber} sem enunciado.`,
      });
      continue;
    }

    const qbQuestionType = mapQbQuestionType(rawType);
    const isTrueFalse = qbQuestionType === 'TRUE_FALSE';
    const options = normalizeOptionsList(q.options ?? q.a ?? null);

    if (isChoiceType(rawType)) {
      const validOptions = (options ?? []).filter(
        ([k, text]) => k.length > 0 && typeof text === 'string' && text.length > 0,
      );
      if (validOptions.length < 2) {
        issues.push({
          field: `questions[${idx}].options`,
          question_number: questionNumber,
          message: `Questão #${questionNumber} (${rawType}) exige pelo menos 2 alternativas válidas.`,
        });
      }
    }

    const gStatus = q.g?.status?.trim().toUpperCase() ?? '';
    const isAnnulled = q.is_annulled === true || gStatus === 'VOID';
    const rawOfficial =
      q.official_answer !== undefined ? q.official_answer : (q.g?.value ?? null);
    const officialAnswer = isAnnulled ? null : normalizeAnswerValue(rawOfficial, isTrueFalse);

    if (!isAnnulled && !officialAnswer) {
      issues.push({
        field: `questions[${idx}].official_answer`,
        question_number: questionNumber,
        message: `Questão #${questionNumber} exige gabarito oficial quando não está anulada.`,
      });
    }

    const materialKeysSet = new Set<string>();
    for (const mk of q.m ?? []) materialKeysSet.add(mk);
    for (const mk of q.shared_material_keys ?? []) materialKeysSet.add(mk);
    if (q.shared_material_key) materialKeysSet.add(q.shared_material_key);

    const materialKeys = Array.from(materialKeysSet);
    for (const mk of materialKeys) {
      if (!materialsByKey.has(mk)) {
        issues.push({
          field: `questions[${idx}].shared_material_key`,
          question_number: questionNumber,
          message: `Questão #${questionNumber} referencia material inexistente "${mk}".`,
        });
      }
    }

    const primaryTax = q.c && q.c.length > 0 ? taxonomyById.get(q.c[0]!) : undefined;
    const canonicalSubjectId =
      q.canonical_subject_id ?? primaryTax?.canonical_subject_id ?? null;
    const canonicalTopicNodeId =
      q.canonical_topic_node_id ?? primaryTax?.canonical_topic_node_id ?? null;

    // Sempre calcula o fingerprint usando a funcao oficial TypeScript do projeto
    const questionFingerprint = buildQuestionFingerprint({
      stem,
      board: data.exam.board ?? null,
      year: data.exam.year ?? null,
    });

    normalizedQuestions.push({
      questionNumber,
      rawType,
      qbQuestionType,
      legacyQuestionType: mapLegacyQuestionType(qbQuestionType),
      stem,
      options,
      materialKeys,
      pageReference: formatPagesValue(q.p),
      officialAnswer,
      isAnnulled,
      isOutdated: q.is_outdated ?? false,
      difficultyLevel: q.difficulty_level ?? null,
      canonicalSubjectId,
      canonicalTopicNodeId,
      questionFingerprint,
      weight: q.w ?? 1,
    });
  }

  if (issues.length > 0) {
    throw new InternalIngestValidationError(
      `Payload JSON v2.0 rejeitado com ${issues.length} erro(s) de integridade.`,
      issues,
    );
  }

  return {
    data,
    materials: Array.from(materialsByKey.values()),
    questions: normalizedQuestions.sort((a, b) => a.questionNumber - b.questionNumber),
  };
}

async function resolveSystemUserId(tx: AppDatabase): Promise<string> {
  const configuredId = process.env.INGESTION_SYSTEM_USER_ID?.trim();
  if (configuredId) {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, configuredId))
      .limit(1);
    if (existing) return existing.id;
  }

  const [byEmail] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, SYSTEM_INGESTOR_EMAIL))
    .limit(1);
  if (byEmail) return byEmail.id;

  const [created] = await tx
    .insert(users)
    .values({
      name: SYSTEM_INGESTOR_NAME,
      email: SYSTEM_INGESTOR_EMAIL,
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
      emailVerified: true,
    })
    .returning({ id: users.id });

  return created!.id;
}

async function ensureUserTaxonomyForCanonical(
  tx: AppDatabase,
  userId: string,
  canonicalSubjectIds: Set<string>,
  canonicalTopicIds: Set<string>,
): Promise<{
  userSubjectByCanonicalId: Map<string, string>;
  userTopicByCanonicalId: Map<string, string>;
}> {
  const userSubjectByCanonicalId = new Map<string, string>();
  const userTopicByCanonicalId = new Map<string, string>();

  if (canonicalSubjectIds.size === 0 && canonicalTopicIds.size === 0) {
    return { userSubjectByCanonicalId, userTopicByCanonicalId };
  }

  const cTopics =
    canonicalTopicIds.size > 0
      ? await tx
          .select({
            id: canonicalTopicNodes.id,
            subjectId: canonicalTopicNodes.subjectId,
            parentId: canonicalTopicNodes.parentId,
            name: canonicalTopicNodes.name,
            normalizedName: canonicalTopicNodes.normalizedName,
          })
          .from(canonicalTopicNodes)
      : [];

  const cTopicById = new Map(cTopics.map((t) => [t.id, t]));
  const neededSubjectIds = new Set(canonicalSubjectIds);
  for (const tid of canonicalTopicIds) {
    const node = cTopicById.get(tid);
    if (node) neededSubjectIds.add(node.subjectId);
  }

  if (neededSubjectIds.size === 0) {
    return { userSubjectByCanonicalId, userTopicByCanonicalId };
  }

  const cSubjects = await tx
    .select({
      id: canonicalSubjects.id,
      name: canonicalSubjects.name,
      normalizedName: canonicalSubjects.normalizedName,
    })
    .from(canonicalSubjects)
    .where(inArray(canonicalSubjects.id, Array.from(neededSubjectIds)));

  for (const cs of cSubjects) {
    const [existingSubj] = await tx
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.userId, userId), eq(subjects.normalizedName, cs.normalizedName)))
      .limit(1);
    if (existingSubj) {
      userSubjectByCanonicalId.set(cs.id, existingSubj.id);
    } else {
      const [insertedSubj] = await tx
        .insert(subjects)
        .values({
          userId,
          name: cs.name,
          normalizedName: cs.normalizedName,
        })
        .returning({ id: subjects.id });
      userSubjectByCanonicalId.set(cs.id, insertedSubj!.id);
    }
  }

  const ensureTopic = async (cTopicId: string): Promise<string | null> => {
    const memo = userTopicByCanonicalId.get(cTopicId);
    if (memo) return memo;
    const node = cTopicById.get(cTopicId);
    if (!node) return null;
    const userSubjId = userSubjectByCanonicalId.get(node.subjectId);
    if (!userSubjId) return null;

    const parentUserTopicId = node.parentId ? await ensureTopic(node.parentId) : null;

    const existingRows = await tx
      .select({ id: topicNodes.id, parentId: topicNodes.parentId })
      .from(topicNodes)
      .where(
        and(
          eq(topicNodes.userId, userId),
          eq(topicNodes.subjectId, userSubjId),
          eq(topicNodes.normalizedName, normalizeTaxonomyLabel(node.name)),
        ),
      );
    const match = existingRows.find((r) => (r.parentId ?? null) === (parentUserTopicId ?? null));
    if (match) {
      userTopicByCanonicalId.set(cTopicId, match.id);
      return match.id;
    }

    const [inserted] = await tx
      .insert(topicNodes)
      .values({
        userId,
        subjectId: userSubjId,
        parentId: parentUserTopicId,
        name: node.name,
        normalizedName: normalizeTaxonomyLabel(node.name),
      })
      .returning({ id: topicNodes.id });

    userTopicByCanonicalId.set(cTopicId, inserted!.id);
    return inserted!.id;
  };

  for (const tid of canonicalTopicIds) {
    await ensureTopic(tid);
  }

  return { userSubjectByCanonicalId, userTopicByCanonicalId };
}

export async function ingestExamV2(
  db: AppDatabase,
  rawPayload: unknown,
): Promise<IngestExamV2Result> {
  const startedAt = Date.now();
  const { data, materials, questions } = normalizeAndValidatePayload(rawPayload);

  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as AppDatabase;
    const userId = await resolveSystemUserId(tx);

    const examKey = data.exam.exam_key.trim();
    const resolvedTitle =
      data.exam.title?.trim() ||
      data.exam.contest?.trim() ||
      data.exam.institution?.trim() ||
      examKey;
    const positionLabel =
      data.exam.position?.trim() ||
      (data.exam.positions && data.exam.positions.length > 0
        ? data.exam.positions.join(', ')
        : null);
    const takenAt = parseTakenAtDate(data.exam.exam_date, data.exam.year);
    const collectedAtDate = data.exam.collected_at ? new Date(data.exam.collected_at) : new Date();
    const safeCollectedAt = Number.isNaN(collectedAtDate.getTime()) ? new Date() : collectedAtDate;
    const sourceHash =
      data.exam.source_hash?.trim() ??
      data.provenance?.source_sha256?.trim() ??
      sha256Hex(JSON.stringify(rawPayload));

    const evalModeRaw = (data.exam.evaluation_mode ?? '').trim().toUpperCase();
    const evaluationMode: 'TRUE_FALSE' | 'MULTIPLE_CHOICE' | 'MIXED' =
      evalModeRaw === 'TRUE_FALSE'
        ? 'TRUE_FALSE'
        : evalModeRaw === 'MULTIPLE_CHOICE' || evalModeRaw === 'SINGLE_CHOICE'
          ? 'MULTIPLE_CHOICE'
          : 'MIXED';

    // 1) UPSERT `exams` por `exam_key`
    const [existingExam] = await tx
      .select({ id: exams.id, userId: exams.userId })
      .from(exams)
      .where(eq(exams.examKey, examKey))
      .limit(1);

    let examId: string;
    let examOwnerId = userId;
    let created = false;

    const examFields = {
      name: resolvedTitle,
      contestName: data.exam.contest?.trim() ?? null,
      board: data.exam.board?.trim() ?? null,
      institution: data.exam.institution?.trim() ?? null,
      examYear: data.exam.year ?? null,
      areaSlug: data.exam.area_slug?.trim() ?? null,
      educationLevel: data.exam.education_level?.trim() ?? null,
      degreeSlug: data.exam.degree_slug?.trim() ?? null,
      sphere: data.exam.sphere ?? null,
      stateUf: data.exam.state_uf ? data.exam.state_uf.toUpperCase() : null,
      municipality: data.exam.municipality?.trim() ?? null,
      sourceUrl: data.exam.source_url?.trim() ?? null,
      collectedAt: safeCollectedAt,
      sourceHash,
      takenAt,
      description: positionLabel ? `Cargo(s): ${positionLabel}` : null,
      expectedQuestionCount: questions.length,
      evaluationMode,
      pointsPerCorrect: String(data.exam.scoring?.correct ?? 1),
      pointsPerWrong: String(data.exam.scoring?.wrong ?? 0),
      pointsPerBlank: String(data.exam.scoring?.blank ?? 0),
      voidPolicy:
        data.exam.scoring?.void_policy?.toUpperCase() === 'AWARD_ALL'
          ? 'AWARD_ALL'
          : data.exam.scoring?.void_policy?.toUpperCase() === 'CUSTOM_POINTS'
            ? 'CUSTOM_POINTS'
            : 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: data.exam.scoring?.allow_negative ?? true,
      updatedAt: new Date(),
    };

    if (existingExam) {
      examId = existingExam.id;
      examOwnerId = existingExam.userId;
      await tx.update(exams).set(examFields).where(eq(exams.id, examId));
    } else {
      created = true;
      const [insertedExam] = await tx
        .insert(exams)
        .values({
          ...examFields,
          userId: examOwnerId,
          examKey,
          originType: 'OFFICIAL_CONTEST',
          status: 'ANALYZED',
        })
        .returning({ id: exams.id });
      examId = insertedExam!.id;
    }

    // 2) Booklet e Answer Key Version padrao
    const [existingBooklet] = await tx
      .select({ id: qbBooklets.id })
      .from(qbBooklets)
      .where(and(eq(qbBooklets.examId, examId), eq(qbBooklets.code, 'DEFAULT')))
      .limit(1);
    const bookletId = existingBooklet
      ? existingBooklet.id
      : (
          await tx
            .insert(qbBooklets)
            .values({
              userId: examOwnerId,
              examId,
              code: 'DEFAULT',
              label: resolvedTitle,
            })
            .returning({ id: qbBooklets.id })
        )[0]!.id;

    const [existingKeyVersion] = await tx
      .select({ id: qbAnswerKeyVersions.id })
      .from(qbAnswerKeyVersions)
      .where(
        and(eq(qbAnswerKeyVersions.examId, examId), eq(qbAnswerKeyVersions.isCurrent, true)),
      )
      .limit(1);
    const answerKeyVersionId = existingKeyVersion
      ? existingKeyVersion.id
      : (
          await tx
            .insert(qbAnswerKeyVersions)
            .values({
              userId: examOwnerId,
              examId,
              versionType: 'DEFINITIVE',
              label: 'Gabarito Definitivo',
              isCurrent: true,
            })
            .returning({ id: qbAnswerKeyVersions.id })
        )[0]!.id;

    // 3) UPSERT `qb_materials` (`shared_materials`) normalizado por contentHash + examId
    const existingMaterials = await tx
      .select({
        id: qbMaterials.id,
        contentHash: qbMaterials.contentHash,
        materialKey: qbMaterials.materialKey,
      })
      .from(qbMaterials)
      .where(eq(qbMaterials.examId, examId));

    const materialIdByHash = new Map(existingMaterials.map((m) => [m.contentHash, m.id]));
    const materialIdByKey = new Map<string, string>();

    for (const mat of materials) {
      const existingId = materialIdByHash.get(mat.contentHash);
      if (existingId) {
        materialIdByKey.set(mat.key, existingId);
        continue;
      }
      const [insertedMat] = await tx
        .insert(qbMaterials)
        .values({
          userId: examOwnerId,
          examId,
          materialKey: mat.key,
          materialType: mat.materialType,
          title: mat.title,
          content: mat.content,
          contentHash: mat.contentHash,
          pageRange: mat.pageRange,
        })
        .returning({ id: qbMaterials.id });
      materialIdByHash.set(mat.contentHash, insertedMat!.id);
      materialIdByKey.set(mat.key, insertedMat!.id);
    }

    // 4) Carrega ocorrencias e estado atual das questoes da prova em lote (sem N+1)
    const [existingOccurrences, existingKeyItems, existingMatLinks, existingLegacyQs] =
      await Promise.all([
        tx
          .select({
            id: qbQuestionOccurrences.id,
            questionNumber: qbQuestionOccurrences.questionNumber,
            questionId: qbQuestionOccurrences.questionId,
            legacyExamQuestionId: qbQuestionOccurrences.legacyExamQuestionId,
            questionType: qbQuestions.questionType,
            statement: qbQuestions.statement,
            optionsJson: qbQuestions.optionsJson,
            isOutdated: qbQuestions.isOutdated,
            difficultyLevel: qbQuestions.difficultyLevel,
            complementaryJson: qbQuestions.complementaryJson,
          })
          .from(qbQuestionOccurrences)
          .innerJoin(qbQuestions, eq(qbQuestions.id, qbQuestionOccurrences.questionId))
          .where(eq(qbQuestionOccurrences.examId, examId)),
        tx
          .select({
            questionId: qbAnswerKeyItems.questionId,
            isVoid: qbAnswerKeyItems.isVoid,
            acceptedAnswerJson: qbAnswerKeyItems.acceptedAnswerJson,
          })
          .from(qbAnswerKeyItems)
          .where(eq(qbAnswerKeyItems.answerKeyVersionId, answerKeyVersionId)),
        tx
          .select({
            questionId: qbQuestionMaterials.questionId,
            materialId: qbQuestionMaterials.materialId,
            sortOrder: qbQuestionMaterials.sortOrder,
          })
          .from(qbQuestionMaterials),
        tx
          .select({
            id: examQuestions.id,
            questionNumber: examQuestions.questionNumber,
          })
          .from(examQuestions)
          .where(eq(examQuestions.examId, examId)),
      ]);

    const occByNumber = new Map(existingOccurrences.map((o) => [o.questionNumber, o]));
    const keyItemByQId = new Map(existingKeyItems.map((k) => [k.questionId, k]));
    const legacyQIdByNumber = new Map(existingLegacyQs.map((q) => [q.questionNumber, q.id]));
    const existingMatIdsByQId = new Map<string, string[]>();
    for (const link of existingMatLinks.sort((a, b) => a.sortOrder - b.sortOrder)) {
      const list = existingMatIdsByQId.get(link.questionId) ?? [];
      list.push(link.materialId);
      existingMatIdsByQId.set(link.questionId, list);
    }

    // Mapeia IDs canonicos para taxonomy privada do usuario tecnico (para question_classifications)
    const canonicalSubjIds = new Set<string>();
    const canonicalTopicIds = new Set<string>();
    for (const q of questions) {
      if (q.canonicalSubjectId) canonicalSubjIds.add(q.canonicalSubjectId);
      if (q.canonicalTopicNodeId) canonicalTopicIds.add(q.canonicalTopicNodeId);
    }
    const { userSubjectByCanonicalId, userTopicByCanonicalId } =
      await ensureUserTaxonomyForCanonical(tx, examOwnerId, canonicalSubjIds, canonicalTopicIds);

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const q of questions) {
      const desiredMatIds: string[] = [];
      for (const mk of q.materialKeys) {
        const matId = materialIdByKey.get(mk);
        if (matId && !desiredMatIds.includes(matId)) desiredMatIds.push(matId);
      }

      const complementaryJson = {
        question_fingerprint: q.questionFingerprint,
        canonical_subject_id: q.canonicalSubjectId,
        canonical_topic_node_id: q.canonicalTopicNodeId,
        is_annulled: q.isAnnulled,
        official_answer: q.officialAnswer,
      };
      const contentHash = sha256Hex(`${q.qbQuestionType}|${q.stem}`);
      const legacyOfficial =
        q.isAnnulled || !q.officialAnswer
          ? null
          : (normalizeQuestionAnswer(q.officialAnswer, q.legacyQuestionType) ?? q.officialAnswer);

      const existingOcc = occByNumber.get(q.questionNumber);

      if (!existingOcc) {
        const [insertedQb] = await tx
          .insert(qbQuestions)
          .values({
            userId: examOwnerId,
            questionType: q.qbQuestionType,
            statement: q.stem,
            optionsJson: q.options,
            complementaryJson,
            board: data.exam.board?.trim() ?? null,
            institution: data.exam.institution?.trim() ?? null,
            contestName: data.exam.contest?.trim() ?? null,
            positionName: positionLabel,
            examYear: data.exam.year ?? null,
            isOutdated: q.isOutdated,
            difficultyLevel: q.difficultyLevel,
            contentHash,
          })
          .returning({ id: qbQuestions.id });
        const qbQuestionId = insertedQb!.id;

        let legacyExamQuestionId = legacyQIdByNumber.get(q.questionNumber) ?? null;
        if (!legacyExamQuestionId) {
          const [insertedLegacy] = await tx
            .insert(examQuestions)
            .values({
              userId: examOwnerId,
              examId,
              questionNumber: q.questionNumber,
              questionType: q.legacyQuestionType,
              statement: q.stem,
              optionsJson: toLegacyOptions(q.options),
              answerState: 'MISSING',
              selectedAnswer: null,
              officialAnswer: legacyOfficial,
              isVoid: q.isAnnulled,
              weight: String(q.weight),
              dataSource: 'JSON_IMPORT',
            })
            .returning({ id: examQuestions.id });
          legacyExamQuestionId = insertedLegacy!.id;
        }

        await tx.insert(qbQuestionOccurrences).values({
          userId: examOwnerId,
          questionId: qbQuestionId,
          examId,
          bookletId,
          legacyExamQuestionId,
          questionNumber: q.questionNumber,
          pageReference: q.pageReference,
        });

        if (desiredMatIds.length > 0) {
          await tx
            .insert(qbQuestionMaterials)
            .values(
              desiredMatIds.map((materialId, sortOrder) => ({
                questionId: qbQuestionId,
                materialId,
                sortOrder,
              })),
            )
            .onConflictDoNothing();
        }

        await tx
          .insert(qbAnswerKeyItems)
          .values({
            answerKeyVersionId,
            questionId: qbQuestionId,
            isVoid: q.isAnnulled,
            acceptedAnswerJson:
              !q.isAnnulled && q.officialAnswer ? { value: q.officialAnswer } : null,
          })
          .onConflictDoNothing();

        if (q.canonicalSubjectId && legacyExamQuestionId) {
          const userSubjId = userSubjectByCanonicalId.get(q.canonicalSubjectId);
          const userTopicId = q.canonicalTopicNodeId
            ? (userTopicByCanonicalId.get(q.canonicalTopicNodeId) ?? null)
            : null;
          if (userSubjId) {
            await tx
              .insert(questionClassifications)
              .values({
                userId: examOwnerId,
                examQuestionId: legacyExamQuestionId,
                subjectId: userSubjId,
                topicNodeId: userTopicId,
                isPrimary: true,
              })
              .onConflictDoNothing();
          }
        }

        insertedCount += 1;
        continue;
      }

      // Questao ja existe: compara apenas campos editoriais para decidir UPDATE vs SKIP
      const existingKeyItem = keyItemByQId.get(existingOcc.questionId);
      const existingKeyVal =
        existingKeyItem &&
        !existingKeyItem.isVoid &&
        isPlainRecord(existingKeyItem.acceptedAnswerJson)
          ? readStringField(existingKeyItem.acceptedAnswerJson, 'value')
          : null;
      const existingComp = isPlainRecord(existingOcc.complementaryJson)
        ? existingOcc.complementaryJson
        : null;
      const existingMatIds = existingMatIdsByQId.get(existingOcc.questionId) ?? [];

      const unchanged =
        existingOcc.questionType === q.qbQuestionType &&
        existingOcc.statement === q.stem &&
        JSON.stringify(existingOcc.optionsJson ?? null) === JSON.stringify(q.options ?? null) &&
        existingOcc.isOutdated === q.isOutdated &&
        (existingOcc.difficultyLevel ?? null) === q.difficultyLevel &&
        (existingKeyItem?.isVoid ?? false) === q.isAnnulled &&
        existingKeyVal === q.officialAnswer &&
        readStringField(existingComp, 'canonical_subject_id') === q.canonicalSubjectId &&
        readStringField(existingComp, 'canonical_topic_node_id') === q.canonicalTopicNodeId &&
        readStringField(existingComp, 'question_fingerprint') === q.questionFingerprint &&
        (readBoolField(existingComp, 'is_annulled') ?? false) === q.isAnnulled &&
        arraysEqual(existingMatIds, desiredMatIds);

      if (unchanged) {
        skippedCount += 1;
        continue;
      }

      // Atualiza preservando qb_questions.id, favoritos, historico e comentarios intactos
      await tx
        .update(qbQuestions)
        .set({
          questionType: q.qbQuestionType,
          statement: q.stem,
          optionsJson: q.options,
          complementaryJson,
          isOutdated: q.isOutdated,
          difficultyLevel: q.difficultyLevel,
          contentHash,
          updatedAt: new Date(),
        })
        .where(eq(qbQuestions.id, existingOcc.questionId));

      await tx
        .delete(qbQuestionMaterials)
        .where(eq(qbQuestionMaterials.questionId, existingOcc.questionId));
      if (desiredMatIds.length > 0) {
        await tx
          .insert(qbQuestionMaterials)
          .values(
            desiredMatIds.map((materialId, sortOrder) => ({
              questionId: existingOcc.questionId,
              materialId,
              sortOrder,
            })),
          )
          .onConflictDoNothing();
      }

      if (existingKeyItem) {
        await tx
          .update(qbAnswerKeyItems)
          .set({
            isVoid: q.isAnnulled,
            acceptedAnswerJson:
              !q.isAnnulled && q.officialAnswer ? { value: q.officialAnswer } : null,
          })
          .where(
            and(
              eq(qbAnswerKeyItems.answerKeyVersionId, answerKeyVersionId),
              eq(qbAnswerKeyItems.questionId, existingOcc.questionId),
            ),
          );
      } else {
        await tx.insert(qbAnswerKeyItems).values({
          answerKeyVersionId,
          questionId: existingOcc.questionId,
          isVoid: q.isAnnulled,
          acceptedAnswerJson:
            !q.isAnnulled && q.officialAnswer ? { value: q.officialAnswer } : null,
        });
      }

      const legacyQId =
        existingOcc.legacyExamQuestionId ?? legacyQIdByNumber.get(q.questionNumber) ?? null;
      if (legacyQId) {
        await tx
          .update(examQuestions)
          .set({
            questionType: q.legacyQuestionType,
            statement: q.stem,
            optionsJson: toLegacyOptions(q.options),
            officialAnswer: legacyOfficial,
            isVoid: q.isAnnulled,
            weight: String(q.weight),
            updatedAt: new Date(),
          })
          .where(eq(examQuestions.id, legacyQId));

        if (q.canonicalSubjectId) {
          const userSubjId = userSubjectByCanonicalId.get(q.canonicalSubjectId);
          const userTopicId = q.canonicalTopicNodeId
            ? (userTopicByCanonicalId.get(q.canonicalTopicNodeId) ?? null)
            : null;
          if (userSubjId) {
            await tx
              .delete(questionClassifications)
              .where(
                and(
                  eq(questionClassifications.examQuestionId, legacyQId),
                  eq(questionClassifications.isPrimary, true),
                ),
              );
            await tx
              .insert(questionClassifications)
              .values({
                userId: examOwnerId,
                examQuestionId: legacyQId,
                subjectId: userSubjId,
                topicNodeId: userTopicId,
                isPrimary: true,
              })
              .onConflictDoNothing();
          }
        }
      }

      updatedCount += 1;
    }

    return {
      exam_id: examId,
      inserted_questions: insertedCount,
      updated_questions: updatedCount,
      skipped_questions: skippedCount,
      duration_ms: Date.now() - startedAt,
      created,
    };
  });
}
