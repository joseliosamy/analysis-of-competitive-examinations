import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import type { AppDatabase } from '@/server/db';
import {
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbBooklets,
  qbMaterials,
  qbQuestionMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  qbSourceDocuments,
} from '@/server/db/schema';

export function sha256Hex(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

export interface PersistQbExamSourceInput {
  userId: string;
  examId: string;
  examTitle: string;
  board?: string | null;
  institution?: string | null;
  contestName?: string | null;
  positionName?: string | null;
  examYear?: number | null;
  bookletCode?: string;
  examFileName?: string | null;
  examFileSha256?: string | null;
  answerKeyFileName?: string | null;
  answerKeyFileSha256?: string | null;
  keyVersionType?: 'PRELIMINARY' | 'DEFINITIVE' | 'RECTIFIED' | 'FINAL';
  keyLabel?: string;
  materials: Array<{
    materialKey: string;
    type: string;
    content: string;
    pages?: number[];
  }>;
  questions: Array<{
    n: number;
    statement: string;
    questionType?: string;
    materialRefs?: string[];
    pages?: number[];
    officialStatus: 'FINAL' | 'PROVISIONAL' | 'VOID' | 'UNKNOWN';
    officialValue: string | null;
  }>;
}

export interface ReusedQbExamBundle {
  sourceDocId: string;
  examId: string;
  questions: Array<{
    questionId: string;
    n: number;
    questionType: string;
    statement: string;
    pages: number[];
    materialRefs: string[];
    officialStatus: string;
    officialValue: string | null;
    w?: number | null;
  }>;
  materials: Array<{
    id: string;
    type: string;
    content: string;
    document_ref: string;
    pages: number[];
  }>;
  keyVersionsCount: number;
}

/**
 * Busca uma prova ja processada anteriormente pelo SHA-256 do PDF do caderno.
 * Permite pular /extract/exam e /extract/key quando a mesma prova ja existe em qb_*.
 */
export async function findReusableExamBySha256(
  db: AppDatabase,
  examFileSha256: string,
): Promise<ReusedQbExamBundle | null> {
  if (!examFileSha256) return null;

  const docs = await db
    .select()
    .from(qbSourceDocuments)
    .where(
      and(
        eq(qbSourceDocuments.fileSha256, examFileSha256),
        eq(qbSourceDocuments.docType, 'BOOKLET'),
        isNotNull(qbSourceDocuments.examId),
      ),
    )
    .limit(1);

  const sourceDoc = docs[0];
  if (!sourceDoc || !sourceDoc.examId) return null;

  const examId = sourceDoc.examId;
  const occurrences = await db
    .select({
      questionNumber: qbQuestionOccurrences.questionNumber,
      pageReference: qbQuestionOccurrences.pageReference,
      questionId: qbQuestions.id,
      questionType: qbQuestions.questionType,
      statement: qbQuestions.statement,
    })
    .from(qbQuestionOccurrences)
    .innerJoin(qbQuestions, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
    .where(eq(qbQuestionOccurrences.examId, examId))
    .orderBy(asc(qbQuestionOccurrences.questionNumber));

  if (occurrences.length === 0) return null;

  const [materialRows, linkRows, keyVersions] = await Promise.all([
    db.select().from(qbMaterials).where(eq(qbMaterials.examId, examId)),
    db.select().from(qbQuestionMaterials),
    db
      .select()
      .from(qbAnswerKeyVersions)
      .where(eq(qbAnswerKeyVersions.examId, examId)),
  ]);

  const currentKey =
    keyVersions.find((k) => k.isCurrent) ??
    keyVersions.find((k) => k.versionType === 'FINAL' || k.versionType === 'DEFINITIVE') ??
    keyVersions[0];

  const keyItems = currentKey
    ? await db
        .select()
        .from(qbAnswerKeyItems)
        .where(eq(qbAnswerKeyItems.answerKeyVersionId, currentKey.id))
    : [];

  const keyByQId = new Map(keyItems.map((k) => [k.questionId, k]));
  const materialKeyById = new Map(materialRows.map((m) => [m.id, m.materialKey]));
  const matRefsByQId = new Map<string, string[]>();

  for (const link of linkRows) {
    const mKey = materialKeyById.get(link.materialId);
    if (!mKey) continue;
    const arr = matRefsByQId.get(link.questionId) ?? [];
    arr.push(mKey);
    matRefsByQId.set(link.questionId, arr);
  }

  return {
    sourceDocId: sourceDoc.id,
    examId,
    questions: occurrences.map((occ) => {
      const k = keyByQId.get(occ.questionId);
      const val =
        k && !k.isVoid && k.acceptedAnswerJson && typeof k.acceptedAnswerJson === 'object'
          ? ((k.acceptedAnswerJson as { value?: unknown }).value as string | null) ?? null
          : null;
      const pages = occ.pageReference
        ? occ.pageReference
            .split(',')
            .map((p) => Number.parseInt(p.trim(), 10))
            .filter((n) => Number.isFinite(n) && n > 0)
        : [];
      return {
        questionId: occ.questionId,
        n: occ.questionNumber,
        questionType: occ.questionType,
        statement: occ.statement,
        pages,
        materialRefs: matRefsByQId.get(occ.questionId) ?? [],
        officialStatus: k?.isVoid
          ? 'VOID'
          : val
            ? currentKey?.versionType === 'PRELIMINARY'
              ? 'PROVISIONAL'
              : 'FINAL'
            : 'UNKNOWN',
        officialValue: val,
      };
    }),
    materials: materialRows.map((m) => ({
      id: m.materialKey,
      type: m.materialType === 'HYPOTHETICAL' ? 'CASE' : m.materialType,
      content: m.content,
      document_ref: 'D1',
      pages: m.pageRange
        ? m.pageRange
            .split(',')
            .map((p) => Number.parseInt(p.trim(), 10))
            .filter((n) => Number.isFinite(n) && n > 0)
        : [],
    })),
    keyVersionsCount: keyVersions.length,
  };
}

function normalizeMaterialTypeForDb(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper === 'CASE') return 'HYPOTHETICAL';
  if (
    ['TEXT', 'HYPOTHETICAL', 'INSTRUCTION', 'TABLE', 'IMAGE_REF', 'FORMULA', 'OTHER'].includes(
      upper,
    )
  ) {
    return upper;
  }
  return 'TEXT';
}

/**
 * Persiste de forma normalizada nas tabelas qb_* preservando PROVA, MATERIAIS,
 * OCORRENCIAS e multiplas versoes de gabarito (PRELIMINARY / FINAL) sem sobrescrever.
 */
export async function persistExamSourceToQb(
  db: AppDatabase,
  input: PersistQbExamSourceInput,
): Promise<{ sourceDocId: string; answerKeyVersionId: string }> {
  const [bookletDoc] = await db
    .insert(qbSourceDocuments)
    .values({
      userId: input.userId,
      examId: input.examId,
      docKey: 'D1',
      docType: 'BOOKLET',
      fileName: input.examFileName ?? 'caderno.pdf',
      fileSha256: input.examFileSha256 ?? null,
    })
    .returning();

  const [booklet] = await db
    .insert(qbBooklets)
    .values({
      userId: input.userId,
      examId: input.examId,
      code: input.bookletCode ?? 'DEFAULT',
      label: input.examTitle,
    })
    .onConflictDoNothing()
    .returning();

  const materialIdByKey = new Map<string, string>();
  for (const mat of input.materials) {
    const [inserted] = await db
      .insert(qbMaterials)
      .values({
        userId: input.userId,
        examId: input.examId,
        materialKey: mat.materialKey,
        materialType: normalizeMaterialTypeForDb(mat.type),
        content: mat.content,
        contentHash: sha256Hex(mat.content),
        sourceDocumentId: bookletDoc?.id ?? null,
        pageRange: mat.pages?.length ? mat.pages.join(', ') : null,
      })
      .returning();
    if (inserted) materialIdByKey.set(mat.materialKey, inserted.id);
  }

  const versionType = input.keyVersionType ?? 'FINAL';
  const [keyVersion] = await db
    .insert(qbAnswerKeyVersions)
    .values({
      userId: input.userId,
      examId: input.examId,
      versionType,
      label:
        input.keyLabel ??
        (versionType === 'PRELIMINARY' ? 'Gabarito Preliminar' : 'Gabarito Definitivo'),
      isCurrent: versionType === 'FINAL' || versionType === 'DEFINITIVE',
    })
    .returning();

  for (const q of input.questions) {
    const [qbQ] = await db
      .insert(qbQuestions)
      .values({
        userId: input.userId,
        questionType: q.questionType ?? 'TRUE_FALSE',
        statement: q.statement,
        board: input.board ?? null,
        institution: input.institution ?? null,
        contestName: input.contestName ?? null,
        positionName: input.positionName ?? null,
        examYear: input.examYear ?? null,
        contentHash: sha256Hex(`${q.questionType ?? 'TRUE_FALSE'}|${q.statement}`),
      })
      .returning();

    if (!qbQ) continue;

    if (q.materialRefs && q.materialRefs.length > 0) {
      let sortOrder = 0;
      for (const ref of q.materialRefs) {
        const matId = materialIdByKey.get(ref);
        if (!matId) continue;
        await db
          .insert(qbQuestionMaterials)
          .values({ questionId: qbQ.id, materialId: matId, sortOrder })
          .onConflictDoNothing();
        sortOrder += 1;
      }
    }

    await db.insert(qbQuestionOccurrences).values({
      userId: input.userId,
      questionId: qbQ.id,
      examId: input.examId,
      bookletId: booklet?.id ?? null,
      sourceDocumentId: bookletDoc?.id ?? null,
      questionNumber: q.n,
      pageReference: q.pages?.length ? q.pages.join(', ') : null,
    });

    if (keyVersion) {
      await db.insert(qbAnswerKeyItems).values({
        answerKeyVersionId: keyVersion.id,
        questionId: qbQ.id,
        isVoid: q.officialStatus === 'VOID',
        acceptedAnswerJson:
          q.officialStatus !== 'VOID' && q.officialValue ? { value: q.officialValue } : null,
      });
    }
  }

  return {
    sourceDocId: bookletDoc!.id,
    answerKeyVersionId: keyVersion!.id,
  };
}

/**
 * Adiciona uma nova versao de gabarito (ex.: FINAL apos PRELIMINARY) sem sobrescrever a anterior.
 */
export async function appendAnswerKeyVersion(
  db: AppDatabase,
  input: {
    userId: string;
    examId: string;
    versionType: 'PRELIMINARY' | 'DEFINITIVE' | 'RECTIFIED' | 'FINAL';
    label: string;
    answersByNumber: Map<number, { isVoid: boolean; value: string | null }>;
  },
): Promise<{ answerKeyVersionId: string }> {
  if (input.versionType === 'FINAL' || input.versionType === 'DEFINITIVE') {
    await db
      .update(qbAnswerKeyVersions)
      .set({ isCurrent: false })
      .where(eq(qbAnswerKeyVersions.examId, input.examId));
  }

  const [newVersion] = await db
    .insert(qbAnswerKeyVersions)
    .values({
      userId: input.userId,
      examId: input.examId,
      versionType: input.versionType,
      label: input.label,
      isCurrent: input.versionType === 'FINAL' || input.versionType === 'DEFINITIVE',
    })
    .returning();

  const occurrences = await db
    .select({
      questionNumber: qbQuestionOccurrences.questionNumber,
      questionId: qbQuestionOccurrences.questionId,
    })
    .from(qbQuestionOccurrences)
    .where(eq(qbQuestionOccurrences.examId, input.examId));

  for (const occ of occurrences) {
    const ans = input.answersByNumber.get(occ.questionNumber);
    if (!ans || !newVersion) continue;
    await db.insert(qbAnswerKeyItems).values({
      answerKeyVersionId: newVersion.id,
      questionId: occ.questionId,
      isVoid: ans.isVoid,
      acceptedAnswerJson: !ans.isVoid && ans.value ? { value: ans.value } : null,
    });
  }

  return { answerKeyVersionId: newVersion!.id };
}

/**
 * Serializador canonico de exportacao: combina PROVA (qb_*) + TENTATIVA no JSON compacto v2.0.
 */
export function buildCanonicalV2ExportPayload(input: {
  exam: CompactV2ImportPayload['exam'];
  bookletCode?: string;
  examFileName?: string | null;
  answerKeyFileName?: string | null;
  answerSheetFileName?: string | null;
  materials: CompactV2ImportPayload['materials'];
  questions: Array<{
    n: number;
    questionType?: string;
    statement: string;
    alternatives?: Array<[string, string | null]> | null;
    pages: number[];
    materialRefs: string[];
    officialStatus: string;
    officialValue: string | null;
    w?: number | null;
  }>;
  attemptsByNumber: Map<number, { status: string; value: string | null }>;
  reviewRequired?: number[];
}): CompactV2ImportPayload {
  const missing: number[] = [];
  const unresolvedAnswers: number[] = [];
  const unresolvedClassifications: number[] = [];
  const seen = new Set<number>();
  const duplicated: number[] = [];

  const questions = input.questions.map((q) => {
    if (seen.has(q.n)) duplicated.push(q.n);
    seen.add(q.n);

    const attempt = input.attemptsByNumber.get(q.n) ?? { status: 'NOT_PROVIDED', value: null };
    if (attempt.status === 'UNREADABLE' || attempt.status === 'UNKNOWN') {
      unresolvedAnswers.push(q.n);
    }
    unresolvedClassifications.push(q.n);

    return {
      n: q.n,
      booklet: 'B1',
      t: q.questionType ?? 'TRUE_FALSE',
      s: q.statement,
      ...(q.alternatives ? { a: q.alternatives } : {}),
      ...(q.w !== undefined && q.w !== null ? { w: q.w } : {}),
      m: q.materialRefs,
      p: q.pages,
      c: [],
      g: {
        status: q.officialStatus,
        value: q.officialStatus === 'VOID' ? null : q.officialValue,
      },
      u: {
        status: attempt.status,
        value: attempt.status === 'ANSWERED' ? attempt.value : null,
      },
    };
  });

  return {
    schema_version: '2.0',
    prompt_version: '2.0.1',
    exam: input.exam,
    booklets: [
      {
        id: 'B1',
        code: input.bookletCode ?? 'DEFAULT',
        version: null,
        expected_questions: questions.length,
      },
    ],
    documents: [
      { id: 'D1', kind: 'EXAM', file_name: input.examFileName ?? null },
      { id: 'D2', kind: 'OFFICIAL_ANSWER_KEY', file_name: input.answerKeyFileName ?? null },
      { id: 'D3', kind: 'CANDIDATE_ANSWERS', file_name: input.answerSheetFileName ?? null },
    ],
    materials: input.materials,
    taxonomies: [],
    questions,
    validation: {
      expected_questions: questions.length,
      extracted_questions: questions.length,
      missing_numbers: missing,
      duplicated_numbers: duplicated,
      unresolved_answers: unresolvedAnswers,
      unresolved_classifications: unresolvedClassifications,
      review_required: input.reviewRequired ?? [],
    },
  };
}
