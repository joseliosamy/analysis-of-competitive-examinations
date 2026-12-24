import { createHash } from 'node:crypto';
import { eq, isNotNull, isNull, and, or, sql } from 'drizzle-orm';
import { getDb, type AppDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbBooklets,
  qbQuestionOccurrences,
  qbQuestions,
  qbSourceDocuments,
} from '@/server/db/schema';
import { extractPublicPosition } from '@/modules/question-bank/fingerprint';

function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

export interface BackfillResult {
  examsProcessed: number;
  questionsInserted: number;
  occurrencesInserted: number;
  keyItemsInserted: number;
}

/**
 * Script idempotente de backfill: popula as tabelas canonicas qb_* a partir de provas
 * antigas que ainda existam apenas em exams / exam_questions.
 */
export async function backfillQbFromExams(db: AppDatabase): Promise<BackfillResult> {
  const existingOccRows = await db
    .select({ legacyExamQuestionId: qbQuestionOccurrences.legacyExamQuestionId })
    .from(qbQuestionOccurrences)
    .where(isNotNull(qbQuestionOccurrences.legacyExamQuestionId));

  const alreadyLinked = new Set(
    existingOccRows
      .map((r) => r.legacyExamQuestionId)
      .filter((id): id is string => Boolean(id)),
  );

  const examRows = await db
    .select()
    .from(exams)
    .where(isNull(exams.archivedAt));

  let examsProcessed = 0;
  let questionsInserted = 0;
  let occurrencesInserted = 0;
  let keyItemsInserted = 0;

  for (const exam of examRows) {
    const qRows = await db
      .select()
      .from(examQuestions)
      .where(
        and(
          eq(examQuestions.examId, exam.id),
          isNotNull(examQuestions.statement),
          sql`length(trim(${examQuestions.statement})) >= 10`,
          or(isNotNull(examQuestions.officialAnswer), eq(examQuestions.isVoid, true)),
        ),
      );

    const pending = qRows.filter((q) => !alreadyLinked.has(q.id));
    if (pending.length === 0) continue;

    examsProcessed += 1;

    // Garante documento fonte / caderno / versao de gabarito idempotentes
    const existingDocs = await db
      .select()
      .from(qbSourceDocuments)
      .where(and(eq(qbSourceDocuments.examId, exam.id), eq(qbSourceDocuments.docType, 'BOOKLET')))
      .limit(1);

    let docId = existingDocs[0]?.id ?? null;
    if (!docId) {
      const [doc] = await db
        .insert(qbSourceDocuments)
        .values({
          userId: exam.userId,
          examId: exam.id,
          docKey: 'D1',
          docType: 'BOOKLET',
          fileName: `${exam.name}.pdf`,
        })
        .returning();
      docId = doc?.id ?? null;
    }

    const existingBooklets = await db
      .select()
      .from(qbBooklets)
      .where(and(eq(qbBooklets.examId, exam.id), eq(qbBooklets.code, 'DEFAULT')))
      .limit(1);

    let bookletId = existingBooklets[0]?.id ?? null;
    if (!bookletId) {
      const [booklet] = await db
        .insert(qbBooklets)
        .values({
          userId: exam.userId,
          examId: exam.id,
          code: 'DEFAULT',
          label: exam.name,
        })
        .onConflictDoNothing()
        .returning();
      bookletId = booklet?.id ?? null;
    }

    const existingKeys = await db
      .select()
      .from(qbAnswerKeyVersions)
      .where(and(eq(qbAnswerKeyVersions.examId, exam.id), eq(qbAnswerKeyVersions.isCurrent, true)))
      .limit(1);

    let keyVersionId = existingKeys[0]?.id ?? null;
    if (!keyVersionId) {
      const [kv] = await db
        .insert(qbAnswerKeyVersions)
        .values({
          userId: exam.userId,
          examId: exam.id,
          versionType: 'DEFINITIVE',
          label: 'Gabarito Definitivo (Backfill)',
          isCurrent: true,
        })
        .returning();
      keyVersionId = kv?.id ?? null;
    }

    const positionName = extractPublicPosition(exam.description);

    for (const q of pending) {
      const stmt = q.statement!.trim();
      const qType = q.questionType === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'SINGLE_CHOICE';
      const contentHash = sha256Hex(`${qType}|${stmt}`);

      const [qbQ] = await db
        .insert(qbQuestions)
        .values({
          userId: exam.userId,
          questionType: qType,
          statement: stmt,
          optionsJson: q.optionsJson ?? null,
          complementaryJson: q.additionalInfo ?? null,
          board: exam.board ?? null,
          institution: exam.institution ?? null,
          contestName: exam.contestName ?? null,
          positionName,
          examYear: exam.examYear ?? null,
          contentHash,
        })
        .returning();

      if (!qbQ) continue;
      questionsInserted += 1;

      await db.insert(qbQuestionOccurrences).values({
        userId: exam.userId,
        questionId: qbQ.id,
        examId: exam.id,
        bookletId,
        sourceDocumentId: docId,
        legacyExamQuestionId: q.id,
        questionNumber: q.questionNumber,
      });
      occurrencesInserted += 1;

      if (keyVersionId) {
        await db
          .insert(qbAnswerKeyItems)
          .values({
            answerKeyVersionId: keyVersionId,
            questionId: qbQ.id,
            isVoid: q.isVoid,
            acceptedAnswerJson:
              !q.isVoid && q.officialAnswer ? { value: q.officialAnswer.trim().toUpperCase() } : null,
          })
          .onConflictDoNothing();
        keyItemsInserted += 1;
      }
    }
  }

  return {
    examsProcessed,
    questionsInserted,
    occurrencesInserted,
    keyItemsInserted,
  };
}

async function runCli() {
  const db = await getDb();
  const res = await backfillQbFromExams(db);
  process.stdout.write(
    `Backfill qb_* concluído: ${res.examsProcessed} prova(s), ${res.questionsInserted} questão(ões), ${res.occurrencesInserted} ocorrência(s), ${res.keyItemsInserted} item(ns) de gabarito.\n`,
  );
  process.exit(0);
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Erro no backfill qb_*:', err);
    process.exit(1);
  });
}
