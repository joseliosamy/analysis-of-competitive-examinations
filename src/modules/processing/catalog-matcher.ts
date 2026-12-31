import 'server-only';
import { and, asc, desc, eq, ilike, isNotNull, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import {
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
import {
  findReusableExamBySha256,
  normalizeAlternativesJson,
  type ReusedQbExamBundle,
} from './qb-persistence';

export interface SelectableCatalogExamItem {
  examId: string;
  title: string;
  board: string | null;
  institution: string | null;
  year: number | null;
  bookletCode: string | null;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  questionCount: number;
  hasOfficialKey: boolean;
  ownedByUser: boolean;
}

export interface ExamIdentificationResult {
  matched: boolean;
  confidence: 'PROVEN' | 'UNCERTAIN' | 'NONE';
  matchMethod: 'CATALOG_SELECTION' | 'SHA256' | 'METADATA' | 'NONE';
  examId: string | null;
  title: string | null;
  board: string | null;
  year: number | null;
  bookletCode: string | null;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' | null;
  questionCount: number | null;
  hasExamQuestions: boolean;
  hasOfficialKey: boolean;
  missingMaterials: Array<'EXAM' | 'KEY' | 'ANSWERS'>;
  candidatesCount: number;
}

/**
 * Lista provas disponiveis para selecao direta pela conta do usuario (Decisao 8).
 * Retorna apenas metadados da prova/caderno e disponibilidade de gabarito — nunca dados individuais de outros usuarios.
 */
export async function listSelectableCatalogExams(
  db: AppDatabase,
  userId: string,
  options?: { query?: string; limit?: number },
): Promise<SelectableCatalogExamItem[]> {
  const limit = Math.min(50, Math.max(1, options?.limit ?? 20));
  const search = options?.query?.trim();

  // Seleciona provas que possuem ocorrencias validas em qb_question_occurrences e pertencem ao usuario ou catalogo
  const whereClause = search
    ? and(
        or(eq(exams.userId, userId), isNotNull(qbBooklets.id)),
        or(
          ilike(exams.name, `%${search}%`),
          ilike(exams.board, `%${search}%`),
          ilike(exams.contestName, `%${search}%`),
        ),
      )
    : or(eq(exams.userId, userId), isNotNull(qbBooklets.id));

  const rows = await db
    .select({
      examId: exams.id,
      ownerId: exams.userId,
      title: exams.name,
      board: exams.board,
      year: exams.examYear,
      evaluationMode: exams.evaluationMode,
      bookletCode: qbBooklets.code,
      questionCount: sql<number>`count(distinct ${qbQuestionOccurrences.questionNumber})::int`,
      keyVersionsCount: sql<number>`count(distinct ${qbAnswerKeyVersions.id})::int`,
    })
    .from(exams)
    .innerJoin(qbQuestionOccurrences, eq(qbQuestionOccurrences.examId, exams.id))
    .leftJoin(qbBooklets, eq(qbBooklets.examId, exams.id))
    .leftJoin(qbAnswerKeyVersions, eq(qbAnswerKeyVersions.examId, exams.id))
    .where(whereClause)
    .groupBy(exams.id, qbBooklets.id)
    .orderBy(desc(exams.createdAt))
    .limit(limit);

  // Deduplica por examId + bookletCode preservando provas com questoes
  const seen = new Set<string>();
  const out: SelectableCatalogExamItem[] = [];
  for (const row of rows) {
    if (row.questionCount <= 0) continue;
    const key = `${row.examId}:${row.bookletCode ?? 'DEFAULT'}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const evalMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' =
      row.evaluationMode === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'SINGLE_CHOICE';
    out.push({
      examId: row.examId,
      title: row.title,
      board: row.board ?? null,
      institution: null,
      year: row.year ?? null,
      bookletCode: row.bookletCode && row.bookletCode !== 'DEFAULT' ? row.bookletCode : null,
      evaluationMode: evalMode,
      questionCount: row.questionCount,
      hasOfficialKey: row.keyVersionsCount > 0,
      ownedByUser: row.ownerId === userId,
    });
  }

  return out;
}

/**
 * Carrega bundle reutilizavel de uma prova do catalogo por examId.
 * Isolamento: le SOMENTE tabelas de enunciados/materiais/gabarito oficial (`qb_*`), nunca respostas individuais.
 */
export async function loadReusableCatalogExamById(
  db: AppDatabase,
  examId: string,
  bookletCode?: string | null,
): Promise<ReusedQbExamBundle | null> {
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

  const [materialRows, linkRows, keyVersions, examRows, bookletRows, sourceDocs] =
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
          examYear: exams.examYear,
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
        .where(eq(qbBooklets.examId, examId)),
      db
        .select({ id: qbSourceDocuments.id })
        .from(qbSourceDocuments)
        .where(eq(qbSourceDocuments.examId, examId))
        .limit(1),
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
    const alternatives = normalizeAlternativesJson(occ.optionsJson);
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

  const hasBrokenSingleChoice = resolvedQuestions.some(
    (q) => q.questionType === 'SINGLE_CHOICE' && (!q.alternatives || q.alternatives.length < 2),
  );
  if (hasBrokenSingleChoice) return null;

  const firstOcc = occurrences[0];
  const examRow = examRows[0];
  const matchedBooklet =
    (bookletCode
      ? bookletRows.find((b) => b.code.toLowerCase() === bookletCode.toLowerCase())
      : null) ?? bookletRows[0];

  return {
    sourceDocId: sourceDocs[0]?.id ?? examId,
    examId,
    metadata: {
      titulo: examRow?.name ?? matchedBooklet?.label ?? null,
      orgao: firstOcc?.institution ?? null,
      banca: firstOcc?.board ?? examRow?.board ?? null,
      ano: firstOcc?.examYear ?? examRow?.examYear ?? null,
      cargo: firstOcc?.positionName ?? null,
      caderno:
        matchedBooklet?.code && matchedBooklet.code !== 'DEFAULT' ? matchedBooklet.code : null,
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

/**
 * Identifica se o arquivo enviado corresponde COM SEGURANCA a uma prova ja cadastrada (Decisoes 8, 9, 13).
 * - SHA-256 exato -> PROVEN (reaproveita imediatamente).
 * - Metadados (banca + ano + titulo + caderno) -> PROVEN apenas se houver correspondencia unica e exata;
 *   caso contrario retorna UNCERTAIN e o fluxo segue para leitura normal dos arquivos.
 */
export async function identifyExamMatch(
  db: AppDatabase,
  userId: string,
  input: {
    examSha256?: string | null;
    catalogExamId?: string | null;
    board?: string | null;
    year?: number | null;
    title?: string | null;
    bookletCode?: string | null;
    hasUserKeyFile?: boolean;
    hasUserAnswers?: boolean;
  },
): Promise<ExamIdentificationResult> {
  const buildMissing = (hasQuestions: boolean, hasKey: boolean): Array<'EXAM' | 'KEY' | 'ANSWERS'> => {
    const missing: Array<'EXAM' | 'KEY' | 'ANSWERS'> = [];
    if (!hasQuestions) missing.push('EXAM');
    if (!hasKey && !input.hasUserKeyFile) missing.push('KEY');
    if (!input.hasUserAnswers) missing.push('ANSWERS');
    return missing;
  };

  // 1. Selecao direta no catalogo
  if (input.catalogExamId) {
    const bundle = await loadReusableCatalogExamById(db, input.catalogExamId, input.bookletCode);
    if (bundle) {
      const hasKey = bundle.questions.some((q) => q.officialStatus !== 'UNKNOWN');
      const evalMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' = bundle.questions.some(
        (q) => q.questionType === 'SINGLE_CHOICE',
      )
        ? 'SINGLE_CHOICE'
        : 'TRUE_FALSE';
      return {
        matched: true,
        confidence: 'PROVEN',
        matchMethod: 'CATALOG_SELECTION',
        examId: bundle.examId,
        title: bundle.metadata.titulo,
        board: bundle.metadata.banca,
        year: bundle.metadata.ano,
        bookletCode: bundle.metadata.caderno,
        evaluationMode: evalMode,
        questionCount: bundle.questions.length,
        hasExamQuestions: true,
        hasOfficialKey: hasKey,
        missingMaterials: buildMissing(true, hasKey),
        candidatesCount: 1,
      };
    }
  }

  // 2. Correspondencia exata por SHA-256 (comprovada)
  if (input.examSha256) {
    const bundle = await findReusableExamBySha256(db, input.examSha256);
    if (bundle) {
      const hasKey = bundle.questions.some((q) => q.officialStatus !== 'UNKNOWN');
      const evalMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' = bundle.questions.some(
        (q) => q.questionType === 'SINGLE_CHOICE',
      )
        ? 'SINGLE_CHOICE'
        : 'TRUE_FALSE';
      return {
        matched: true,
        confidence: 'PROVEN',
        matchMethod: 'SHA256',
        examId: bundle.examId,
        title: bundle.metadata.titulo,
        board: bundle.metadata.banca,
        year: bundle.metadata.ano,
        bookletCode: bundle.metadata.caderno,
        evaluationMode: evalMode,
        questionCount: bundle.questions.length,
        hasExamQuestions: true,
        hasOfficialKey: hasKey,
        missingMaterials: buildMissing(true, hasKey),
        candidatesCount: 1,
      };
    }
  }

  // 3. Busca por metadados (banca + ano + titulo): apenas sinaliza candidatos; nunca reaproveita sem certeza
  if (input.title && input.title.trim().length >= 4 && input.year) {
    const candidates = await listSelectableCatalogExams(db, userId, {
      query: input.title.trim(),
      limit: 5,
    });
    const exactCandidates = candidates.filter((c) => {
      const sameYear = c.year === input.year;
      const sameTitle = c.title.trim().toLowerCase() === input.title!.trim().toLowerCase();
      const sameBoard =
        !input.board ||
        !c.board ||
        c.board.toLowerCase().includes(input.board.toLowerCase()) ||
        input.board.toLowerCase().includes(c.board.toLowerCase());
      const sameBooklet =
        !input.bookletCode ||
        !c.bookletCode ||
        c.bookletCode.toLowerCase() === input.bookletCode.toLowerCase();
      return sameYear && sameTitle && sameBoard && sameBooklet;
    });

    if (exactCandidates.length === 1 && input.bookletCode && exactCandidates[0]!.bookletCode) {
      const match = exactCandidates[0]!;
      return {
        matched: true,
        confidence: 'PROVEN',
        matchMethod: 'METADATA',
        examId: match.examId,
        title: match.title,
        board: match.board,
        year: match.year,
        bookletCode: match.bookletCode,
        evaluationMode: match.evaluationMode,
        questionCount: match.questionCount,
        hasExamQuestions: true,
        hasOfficialKey: match.hasOfficialKey,
        missingMaterials: buildMissing(true, match.hasOfficialKey),
        candidatesCount: 1,
      };
    }

    if (candidates.length > 0) {
      return {
        matched: false,
        confidence: 'UNCERTAIN',
        matchMethod: 'METADATA',
        examId: null,
        title: null,
        board: null,
        year: null,
        bookletCode: null,
        evaluationMode: null,
        questionCount: null,
        hasExamQuestions: false,
        hasOfficialKey: false,
        missingMaterials: buildMissing(false, false),
        candidatesCount: candidates.length,
      };
    }
  }

  return {
    matched: false,
    confidence: 'NONE',
    matchMethod: 'NONE',
    examId: null,
    title: null,
    board: null,
    year: null,
    bookletCode: null,
    evaluationMode: null,
    questionCount: null,
    hasExamQuestions: false,
    hasOfficialKey: false,
    missingMaterials: buildMissing(false, false),
    candidatesCount: 0,
  };
}
