import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import type { AppDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbBooklets,
  qbMaterials,
  qbQuestionMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  qbSourceDocuments,
} from '@/server/db/schema';

export function normalizeAlternativesJson(
  raw: unknown,
): Array<[string, string | null]> | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: Array<[string, string | null]> = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 1 && typeof item[0] === 'string' && item[0].trim()) {
      const text = item[1] === null || item[1] === undefined ? null : String(item[1]);
      out.push([item[0].trim(), text]);
    } else if (item && typeof item === 'object' && 'key' in item) {
      const rec = item as { key?: unknown; text?: unknown };
      if (typeof rec.key === 'string' && rec.key.trim()) {
        const text = rec.text === null || rec.text === undefined ? null : String(rec.text);
        out.push([rec.key.trim(), text]);
      }
    }
  }
  return out.length > 0 ? out : null;
}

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
    alternatives?: Array<[string, string | null]> | null;
    materialRefs?: string[];
    pages?: number[];
    officialStatus: 'FINAL' | 'PROVISIONAL' | 'VOID' | 'UNKNOWN';
    officialValue: string | null;
  }>;
}

export interface ReusedQbExamBundle {
  sourceDocId: string;
  examId: string;
  metadata: {
    titulo: string | null;
    orgao: string | null;
    banca: string | null;
    ano: number | null;
    cargo: string | null;
    caderno: string | null;
  };
  questions: Array<{
    questionId: string;
    n: number;
    questionType: string;
    statement: string;
    alternatives?: Array<[string, string | null]> | null;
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
      optionsJson: qbQuestions.optionsJson,
      board: qbQuestions.board,
      institution: qbQuestions.institution,
      contestName: qbQuestions.contestName,
      positionName: qbQuestions.positionName,
      examYear: qbQuestions.examYear,
    })
    .from(qbQuestionOccurrences)
    .innerJoin(qbQuestions, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
    .where(eq(qbQuestionOccurrences.examId, examId))
    .orderBy(asc(qbQuestionOccurrences.questionNumber));

  if (occurrences.length === 0) return null;

  const [materialRows, linkRows, keyVersions, examRows, bookletRows, fallbackExamQuestions] =
    await Promise.all([
      db.select().from(qbMaterials).where(eq(qbMaterials.examId, examId)),
      db.select().from(qbQuestionMaterials),
      db
        .select()
        .from(qbAnswerKeyVersions)
        .where(eq(qbAnswerKeyVersions.examId, examId)),
      db
        .select({
          name: exams.name,
          board: exams.board,
          contestName: exams.contestName,
        })
        .from(exams)
        .where(eq(exams.id, examId))
        .limit(1),
      db
        .select({
          code: qbBooklets.code,
          label: qbBooklets.label,
        })
        .from(qbBooklets)
        .where(eq(qbBooklets.examId, examId))
        .limit(1),
      db
        .select({
          questionNumber: examQuestions.questionNumber,
          optionsJson: examQuestions.optionsJson,
        })
        .from(examQuestions)
        .where(eq(examQuestions.examId, examId)),
    ]);

  const fallbackOptionsByNumber = new Map<number, Array<[string, string | null]>>();
  for (const eqRow of fallbackExamQuestions) {
    const normalized = normalizeAlternativesJson(eqRow.optionsJson);
    if (normalized) {
      fallbackOptionsByNumber.set(eqRow.questionNumber, normalized);
    }
  }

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

  const resolvedQuestions = occurrences.map((occ) => {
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
    const alternatives =
      normalizeAlternativesJson(occ.optionsJson) ??
      fallbackOptionsByNumber.get(occ.questionNumber) ??
      null;
    return {
      questionId: occ.questionId,
      n: occ.questionNumber,
      questionType: occ.questionType,
      statement: occ.statement,
      ...(alternatives ? { alternatives } : {}),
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
  });

  // Guarda de integridade: se for prova SINGLE_CHOICE mas o registro antigo nao possuir
  // alternativas validas (>= 2) nem em qb_questions nem em exam_questions, nao reutilizar cache quebrado.
  const hasBrokenSingleChoice = resolvedQuestions.some(
    (q) => q.questionType === 'SINGLE_CHOICE' && (!q.alternatives || q.alternatives.length < 2),
  );
  if (hasBrokenSingleChoice) {
    return null;
  }

  const firstOcc = occurrences[0];
  const examRow = examRows[0];
  const bookletRow = bookletRows[0];

  return {
    sourceDocId: sourceDoc.id,
    examId,
    metadata: {
      titulo: examRow?.name ?? bookletRow?.label ?? null,
      orgao: firstOcc?.institution ?? null,
      banca: firstOcc?.board ?? examRow?.board ?? null,
      ano: firstOcc?.examYear ?? null,
      cargo: firstOcc?.positionName ?? null,
      caderno: bookletRow?.code && bookletRow.code !== 'DEFAULT' ? bookletRow.code : null,
    },
    questions: resolvedQuestions,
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
 * Otimizado com bulk inserts para reduzir centenas de round-trips sequenciais em bancos
 * serverless (ex.: Neon) para ~5 queries por prova.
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
    .returning({ id: qbSourceDocuments.id });

  const versionType = input.keyVersionType ?? 'FINAL';
  const [bookletRows, keyVersionRows, materialRows] = await Promise.all([
    db
      .insert(qbBooklets)
      .values({
        userId: input.userId,
        examId: input.examId,
        code: input.bookletCode ?? 'DEFAULT',
        label: input.examTitle,
      })
      .onConflictDoNothing()
      .returning({ id: qbBooklets.id }),
    db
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
      .returning({ id: qbAnswerKeyVersions.id }),
    input.materials.length > 0
      ? db
          .insert(qbMaterials)
          .values(
            input.materials.map((mat) => ({
              userId: input.userId,
              examId: input.examId,
              materialKey: mat.materialKey,
              materialType: normalizeMaterialTypeForDb(mat.type),
              content: mat.content,
              contentHash: sha256Hex(mat.content),
              sourceDocumentId: bookletDoc?.id ?? null,
              pageRange: mat.pages?.length ? mat.pages.join(', ') : null,
            })),
          )
          .returning({ id: qbMaterials.id, materialKey: qbMaterials.materialKey })
      : Promise.resolve([] as Array<{ id: string; materialKey: string }>),
  ]);

  const booklet = bookletRows[0];
  const keyVersion = keyVersionRows[0];
  const materialIdByKey = new Map<string, string>();
  for (const row of materialRows) {
    materialIdByKey.set(row.materialKey, row.id);
  }

  if (input.questions.length > 0) {
    // 1) Bulk insert de todas as questoes preservando a ordem de insercao
    const insertedQuestions = await db
      .insert(qbQuestions)
      .values(
        input.questions.map((q) => ({
          userId: input.userId,
          questionType: q.questionType ?? 'TRUE_FALSE',
          statement: q.statement,
          optionsJson: q.alternatives ?? null,
          board: input.board ?? null,
          institution: input.institution ?? null,
          contestName: input.contestName ?? null,
          positionName: input.positionName ?? null,
          examYear: input.examYear ?? null,
          contentHash: sha256Hex(`${q.questionType ?? 'TRUE_FALSE'}|${q.statement}`),
        })),
      )
      .returning({ id: qbQuestions.id });

    const materialLinks: Array<{ questionId: string; materialId: string; sortOrder: number }> = [];
    const occurrenceRows: Array<typeof qbQuestionOccurrences.$inferInsert> = [];
    const answerKeyRows: Array<typeof qbAnswerKeyItems.$inferInsert> = [];

    for (let i = 0; i < input.questions.length; i += 1) {
      const q = input.questions[i]!;
      const qbQ = insertedQuestions[i];
      if (!qbQ) continue;

      if (q.materialRefs && q.materialRefs.length > 0) {
        const seenMatIds = new Set<string>();
        let sortOrder = 0;
        for (const ref of q.materialRefs) {
          const matId = materialIdByKey.get(ref);
          if (!matId || seenMatIds.has(matId)) continue;
          seenMatIds.add(matId);
          materialLinks.push({ questionId: qbQ.id, materialId: matId, sortOrder });
          sortOrder += 1;
        }
      }

      occurrenceRows.push({
        userId: input.userId,
        questionId: qbQ.id,
        examId: input.examId,
        bookletId: booklet?.id ?? null,
        sourceDocumentId: bookletDoc?.id ?? null,
        questionNumber: q.n,
        pageReference: q.pages?.length ? q.pages.join(', ') : null,
      });

      if (keyVersion) {
        answerKeyRows.push({
          answerKeyVersionId: keyVersion.id,
          questionId: qbQ.id,
          isVoid: q.officialStatus === 'VOID',
          acceptedAnswerJson:
            q.officialStatus !== 'VOID' && q.officialValue ? { value: q.officialValue } : null,
        });
      }
    }

    // 2) Executa links de materiais, ocorrencias e gabaritos em paralelo (3 queries bulk)
    await Promise.all([
      materialLinks.length > 0
        ? db.insert(qbQuestionMaterials).values(materialLinks).onConflictDoNothing()
        : Promise.resolve(),
      occurrenceRows.length > 0
        ? db.insert(qbQuestionOccurrences).values(occurrenceRows)
        : Promise.resolve(),
      answerKeyRows.length > 0
        ? db.insert(qbAnswerKeyItems).values(answerKeyRows)
        : Promise.resolve(),
    ]);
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
