import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { invalidateTenantExamCache } from '@/lib/cache/tags';
import {
  ASSESSMENT_ENGINE_VERSION,
  evaluateExamQuestions,
  type ScoringRuleConfig,
} from '@/modules/assessment/engine';
import {
  applyImmediateExamDisciplines,
  classifyExamQuestionsPersistently,
  discoverOfficialRuleForExam,
} from '@/modules/processing/parallel-classification';
import { resolveLocalRule } from '@/modules/processing/parallel-rules';
import {
  buildExamTitleFromMetadata,
  readMarks,
  type LocalReading,
  type LocalReadingMetadata,
} from '@/modules/processing/parallel-score';
import type { AppDatabase } from '@/server/db';
import { examEvaluations, examQuestions, exams, questionClassifications } from '@/server/db/schema';
import { extractBackgroundQuestions, getCachedPublicExamBytes } from '@/server/parallel-reader';
import { runAfterResponse } from '@/server/runtime/after';

const globalForBg = globalThis as unknown as {
  __concursoBgExtractionInFlight?: Set<string>;
};
const bgInFlight: Set<string> =
  globalForBg.__concursoBgExtractionInFlight ??
  (globalForBg.__concursoBgExtractionInFlight = new Set<string>());

export function isBackgroundExtractionInFlight(examId: string): boolean {
  return bgInFlight.has(examId);
}

function todayLocalIsoDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export interface ParallelCommitInput {
  reading: LocalReading;
  marks: string;
  examName?: string;
  takenAt?: string;
  /** Permite desativar enriquecimento pós-resposta em testes de latência pura. */
  scheduleBackgroundEnrichment?: boolean;
}

export interface ParallelCommitResult {
  examId: string;
  evaluationId: string;
  alreadyCommitted: boolean;
  persistMs: number;
  backgroundScheduled: boolean;
  summary: {
    correct: number;
    wrong: number;
    blank: number;
    void: number;
    pending: number;
    accuracy: number | null;
    score: number | null;
    possible: number | null;
  };
}

function formatNumeric4(value: number): string {
  return value.toFixed(4);
}

function mergeReadingMetadata(
  reading: LocalReading,
  profileMeta?: Partial<LocalReadingMetadata>,
): LocalReadingMetadata {
  const src = reading.metadata;
  return {
    institution: src?.institution ?? profileMeta?.institution ?? null,
    role: src?.role ?? profileMeta?.role ?? null,
    board: src?.board ?? profileMeta?.board ?? null,
    examYear: src?.examYear ?? profileMeta?.examYear ?? null,
    originalExamDate: src?.originalExamDate ?? profileMeta?.originalExamDate ?? null,
    bookletVersion: src?.bookletVersion ?? profileMeta?.bookletVersion ?? (reading.version || null),
    disciplines:
      src?.disciplines && src.disciplines.length > 0
        ? src.disciplines
        : (profileMeta?.disciplines ?? []),
    weightsFromCover: Boolean(src?.weightsFromCover || profileMeta?.weightsFromCover),
  };
}

function buildDescriptionFromMetadata(
  reading: LocalReading,
  meta: LocalReadingMetadata,
): string | null {
  const parts: string[] = [];
  if (meta.originalExamDate) parts.push(`Aplicação original: ${meta.originalExamDate}`);
  if (meta.bookletVersion) parts.push(`Caderno: ${meta.bookletVersion}`);
  parts.push(
    reading.mode === 'TRUE_FALSE'
      ? 'Certo ou Errado'
      : `Múltipla escolha (${reading.choices.length} alternativas)`,
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

function buildOfficialAnswersHash(reading: LocalReading): string {
  return createHash('sha256')
    .update(`${reading.id ?? 'generic'}|${reading.answers}|${reading.weights.join(',')}`)
    .digest('hex');
}

function buildAttemptSourceHash(
  userId: string,
  reading: LocalReading,
  marks: string,
  takenAt: string,
): string {
  return createHash('sha256')
    .update(
      `parallel-v1|${userId}|${reading.id ?? 'generic'}|${reading.answers}|${marks}|${takenAt}`,
    )
    .digest('hex');
}

/**
 * Grava atomicamente uma tentativa corrigida pelo motor paralelo (exams + exam_questions +
 * exam_evaluations) de forma idempotente, escopada por userId, e agenda a extração de
 * enunciados/materiais em segundo plano via `runAfterResponse()`.
 */
export async function commitParallelAttempt(
  db: AppDatabase,
  userId: string,
  input: ParallelCommitInput,
): Promise<ParallelCommitResult> {
  const started = performance.now();
  const { reading } = input;
  if (!reading.id) {
    throw new Error('A correspondência entre o caderno e o gabarito ainda não foi validada.');
  }

  const parsedMarks = readMarks(input.marks, reading.answers.length, reading.choices);
  const canonicalMarks = parsedMarks.join('');
  const takenAt = input.takenAt ?? todayLocalIsoDate();
  const sourceHash = buildAttemptSourceHash(userId, reading, canonicalMarks, takenAt);
  const utcFallbackHash = buildAttemptSourceHash(
    userId,
    reading,
    canonicalMarks,
    new Date().toISOString().slice(0, 10),
  );

  const profile = resolveLocalRule(reading);
  const rule: ScoringRuleConfig & { divisor?: number } = profile?.rule ?? {
    pointsPerCorrect: 1,
    pointsPerWrong: 0,
    pointsPerBlank: 0,
    voidPolicy: 'EXCLUDE_FROM_TOTAL',
    allowNegativeScore: false,
  };
  const divisor = rule.divisor ?? 1;
  const mergedMeta = mergeReadingMetadata(reading, profile?.metadata);
  const expectedExamName = (
    input.examName?.trim() || buildExamTitleFromMetadata(reading, mergedMeta)
  ).slice(0, 180);
  const expectedDescription = buildDescriptionFromMetadata(reading, mergedMeta);
  const ruleConfirmed = Boolean(profile);

  // Idempotency check scoped strictly to this user (also catches earlier UTC-dated attempt on same day)
  const existingCandidates = await db
    .select({
      id: exams.id,
      name: exams.name,
      institution: exams.institution,
      board: exams.board,
      voidPolicy: exams.voidPolicy,
      version: exams.version,
    })
    .from(exams)
    .where(and(eq(exams.userId, userId), eq(exams.sourceHash, sourceHash)))
    .limit(1);

  let existingExam = existingCandidates[0];
  if (!existingExam && utcFallbackHash !== sourceHash) {
    const [utcCandidate] = await db
      .select({
        id: exams.id,
        name: exams.name,
        institution: exams.institution,
        board: exams.board,
        voidPolicy: exams.voidPolicy,
        version: exams.version,
      })
      .from(exams)
      .where(and(eq(exams.userId, userId), eq(exams.sourceHash, utcFallbackHash)))
      .limit(1);
    existingExam = utcCandidate;
  }

  const questionRows = [...reading.answers].map((officialLetter, index) => {
    const qNumber = index + 1;
    const mark = parsedMarks[index];
    const isDoubleMark = mark === '!';
    const marked = Boolean(mark && reading.choices.includes(mark));
    const doubleMarkWrongChoice =
      [...reading.choices].find((opt) => opt !== officialLetter) ?? reading.choices[0] ?? 'A';
    const answerState: 'ANSWERED' | 'BLANK' | 'MISSING' =
      marked || isDoubleMark ? 'ANSWERED' : mark === '-' ? 'BLANK' : 'MISSING';
    const selectedAnswer = marked ? (mark ?? null) : isDoubleMark ? doubleMarkWrongChoice : null;
    const isVoid = officialLetter === 'X';
    const officialAnswer = isVoid ? null : officialLetter;
    const matchedWeightRule = rule.weightRules?.find(
      (wr) => qNumber >= wr.from && qNumber <= wr.to && wr.weight > 0,
    );
    const questionWeight = reading.weights[index] ?? matchedWeightRule?.weight ?? 1;

    return {
      id: randomUUID(),
      questionNumber: qNumber,
      questionType: reading.mode,
      validOptionKeys: [...reading.choices],
      answerState,
      selectedAnswer,
      officialAnswer,
      isVoid,
      isDoubleMark,
      weight: questionWeight,
    };
  });

  const evaluation = evaluateExamQuestions(
    questionRows.map((q) => ({
      id: q.id,
      questionNumber: q.questionNumber,
      questionType: q.questionType,
      validOptionKeys: q.validOptionKeys,
      answerState: q.answerState,
      selectedAnswer: q.selectedAnswer,
      officialAnswer: q.officialAnswer,
      isVoid: q.isVoid,
      weight: q.weight,
    })),
    rule,
  );
  const summary = evaluation.summary;
  const officialAnswersHash = buildOfficialAnswersHash(reading);

  const scheduleEnrichmentForExam = async (targetExamId: string, alreadyConfirmed: boolean) => {
    const cachedPdf = getCachedPublicExamBytes(reading.id!);
    const shouldRunBg =
      input.scheduleBackgroundEnrichment !== false && (Boolean(cachedPdf) || !alreadyConfirmed);
    if (!shouldRunBg) return false;
    const bookletId = reading.id!;
    const total = reading.answers.length;
    const choices = reading.choices;
    const mode = reading.mode;
    await runAfterResponse(async () => {
      if (bgInFlight.has(targetExamId)) return;
      bgInFlight.add(targetExamId);
      try {
        if (!alreadyConfirmed) {
          await discoverOfficialRuleForExam(db, userId, targetExamId);
        }
        if (cachedPdf) {
          const missingStmtRows = await db
            .select({ id: examQuestions.id })
            .from(examQuestions)
            .where(
              and(
                eq(examQuestions.examId, targetExamId),
                eq(examQuestions.userId, userId),
                isNull(examQuestions.statement),
              ),
            );
          if (missingStmtRows.length > 0) {
            const bg = await extractBackgroundQuestions({
              exam: cachedPdf,
              total,
              choices,
              mode,
              bookletId,
            });
            for (const item of bg.questions) {
              if (!item.statement && item.options.length === 0) continue;
              await db
                .update(examQuestions)
                .set({
                  statement: item.statement,
                  optionsJson:
                    item.options.length > 0
                      ? item.options.map((o) => ({ key: o.key, text: o.text }))
                      : null,
                  additionalInfo: {
                    backgroundStatus: item.status,
                    pageNumber: item.pageNumber,
                    cropValid: item.cropValid,
                    cropReason: item.cropReason,
                    classificationState: 'PENDING',
                  },
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(examQuestions.examId, targetExamId),
                    eq(examQuestions.userId, userId),
                    eq(examQuestions.questionNumber, item.questionNumber),
                  ),
                );
            }
          }
          // Camada 2 persistente: classifica Assunto e Subassunto a partir dos enunciados reais
          await classifyExamQuestionsPersistently(db, userId, targetExamId, {
            batchSize: 15,
            maxBatchesPerCall: 6,
          });
        }
        invalidateTenantExamCache(userId, targetExamId);
      } catch (err) {
        console.error(
          '[parallel-commit] Falha em enriquecimento de enunciados/classificação em segundo plano:',
          err,
        );
      } finally {
        bgInFlight.delete(targetExamId);
      }
    });
    return true;
  };

  if (existingExam) {
    const [[existingEval], existingQs, existingClassifs] = await Promise.all([
      db
        .select({
          id: examEvaluations.id,
          summaryJson: examEvaluations.summaryJson,
          detailsSnapshotJson: examEvaluations.detailsSnapshotJson,
        })
        .from(examEvaluations)
        .where(and(eq(examEvaluations.examId, existingExam.id), eq(examEvaluations.userId, userId)))
        .orderBy(desc(examEvaluations.evaluatedAt))
        .limit(1),
      db
        .select({
          id: examQuestions.id,
          questionNumber: examQuestions.questionNumber,
          weight: examQuestions.weight,
          statement: examQuestions.statement,
        })
        .from(examQuestions)
        .where(and(eq(examQuestions.examId, existingExam.id), eq(examQuestions.userId, userId))),
      db
        .select({ id: questionClassifications.id })
        .from(questionClassifications)
        .innerJoin(examQuestions, eq(examQuestions.id, questionClassifications.examQuestionId))
        .where(
          and(
            eq(examQuestions.examId, existingExam.id),
            eq(examQuestions.userId, userId),
            eq(questionClassifications.userId, userId),
            eq(questionClassifications.isPrimary, true),
          ),
        ),
    ]);

    const prevDetails =
      ((existingEval?.detailsSnapshotJson ?? {}) as Record<string, unknown>) || {};
    const needsMetaUpgrade =
      (existingExam.name.startsWith('Prova objetiva') &&
        !expectedExamName.startsWith('Prova objetiva')) ||
      (!existingExam.institution && Boolean(mergedMeta.institution)) ||
      (!existingExam.board && Boolean(mergedMeta.board));
    const needsRuleUpgrade =
      ruleConfirmed &&
      (prevDetails.ruleConfirmed === false ||
        existingExam.voidPolicy !== rule.voidPolicy ||
        existingQs.some((q) => {
          const expectedQ = questionRows.find((qr) => qr.questionNumber === q.questionNumber);
          return expectedQ && Math.abs(Number(q.weight) - expectedQ.weight) > 0.0001;
        }));
    const needsDisciplines =
      Boolean(mergedMeta.disciplines && mergedMeta.disciplines.length > 0) &&
      existingClassifs.length === 0;
    const needsStatements = existingQs.some((q) => !q.statement);

    let evaluationIdOut = existingEval?.id ?? '';
    let bgScheduled = false;

    if (needsMetaUpgrade || needsRuleUpgrade || needsDisciplines) {
      evaluationIdOut = randomUUID();
      await db.transaction(async (tx) => {
        await tx
          .update(exams)
          .set({
            name: expectedExamName,
            contestName: mergedMeta.role ?? null,
            board: mergedMeta.board ?? null,
            institution: mergedMeta.institution ?? null,
            examYear: mergedMeta.examYear ?? null,
            description: expectedDescription,
            takenAt,
            sourceHash,
            pointsPerCorrect: formatNumeric4(Number(rule.pointsPerCorrect)),
            pointsPerWrong: formatNumeric4(Number(rule.pointsPerWrong)),
            pointsPerBlank: formatNumeric4(Number(rule.pointsPerBlank)),
            voidPolicy: rule.voidPolicy,
            allowNegativeScore: rule.allowNegativeScore,
            status: summary.pendingCount > 0 ? 'INCOMPLETE' : 'CORRECTED',
            updatedAt: new Date(),
          })
          .where(and(eq(exams.id, existingExam.id), eq(exams.userId, userId)));

        for (const qr of questionRows) {
          await tx
            .update(examQuestions)
            .set({ weight: formatNumeric4(qr.weight), updatedAt: new Date() })
            .where(
              and(
                eq(examQuestions.examId, existingExam.id),
                eq(examQuestions.userId, userId),
                eq(examQuestions.questionNumber, qr.questionNumber),
              ),
            );
        }

        await tx.insert(examEvaluations).values({
          id: evaluationIdOut,
          userId,
          examId: existingExam.id,
          engineVersion: ASSESSMENT_ENGINE_VERSION,
          examVersion: existingExam.version,
          triggerReason: 'PARALLEL_RECONCILED',
          officialAnswersHash,
          scoringSnapshotJson: rule,
          summaryJson: summary,
          detailsSnapshotJson: {
            ...prevDetails,
            pairId: reading.id,
            catalogVerified: reading.catalogVerified,
            provisional: reading.provisional,
            divisor,
            sources: profile?.sources ?? [],
            note: profile?.note ?? null,
            ruleConfirmed,
            ruleResolutionStatus: ruleConfirmed ? 'CONFIRMED' : 'PENDING_DISCOVERY',
            rulePendingReason: ruleConfirmed
              ? null
              : 'Regra oficial do edital em verificação — exibindo apenas contagens e aproveitamento simples.',
            originalExamDate: mergedMeta.originalExamDate ?? null,
            bookletVersion: mergedMeta.bookletVersion ?? null,
            choicesCount: reading.choices.length,
            weightsFromCover: Boolean(mergedMeta.weightsFromCover),
            classificationProgress: {
              total: reading.answers.length,
              withSubject:
                mergedMeta.disciplines && mergedMeta.disciplines.length > 0
                  ? reading.answers.length
                  : existingClassifs.length,
              withTopic: 0,
              pending: reading.answers.length,
              status: 'IN_PROGRESS',
            },
          },
        });
      });

      if (needsDisciplines && mergedMeta.disciplines) {
        const qIdByNum = new Map(existingQs.map((q) => [q.questionNumber, q.id]));
        await applyImmediateExamDisciplines(
          db,
          userId,
          existingExam.id,
          qIdByNum,
          mergedMeta.disciplines,
        );
      }

      invalidateTenantExamCache(userId, existingExam.id);
    }

    if (needsStatements || needsDisciplines) {
      bgScheduled = await scheduleEnrichmentForExam(existingExam.id, ruleConfirmed);
    }

    return {
      examId: existingExam.id,
      evaluationId: evaluationIdOut,
      alreadyCommitted: true,
      persistMs: Math.round((performance.now() - started) * 100) / 100,
      backgroundScheduled: bgScheduled,
      summary: {
        correct: summary.correctCount,
        wrong: summary.incorrectCount,
        blank: summary.blankCount,
        void: summary.voidCount,
        pending: summary.pendingCount,
        accuracy: summary.overallAccuracyPct,
        score: profile && !summary.pendingCount ? Number(summary.netScoreExact) / divisor : null,
        possible:
          profile && !summary.pendingCount ? Number(summary.maxPossibleScoreExact) / divisor : null,
      },
    };
  }

  const examId = randomUUID();
  const evaluationId = randomUUID();
  const examName = expectedExamName;
  const description = expectedDescription;
  const hasDisciplines = Boolean(mergedMeta.disciplines && mergedMeta.disciplines.length > 0);
  const initialClassificationProgress = {
    total: reading.answers.length,
    withSubject: hasDisciplines ? reading.answers.length : 0,
    withTopic: 0,
    pending: reading.answers.length,
    status: 'IN_PROGRESS' as const,
  };

  await db.transaction(async (tx) => {
    await tx.insert(exams).values({
      id: examId,
      userId,
      name: examName,
      contestName: mergedMeta.role ?? null,
      board: mergedMeta.board ?? null,
      institution: mergedMeta.institution ?? null,
      examYear: mergedMeta.examYear ?? null,
      description,
      sourceHash,
      takenAt,
      expectedQuestionCount: reading.answers.length,
      originType: 'OFFICIAL_CONTEST',
      evaluationMode: reading.mode,
      pointsPerCorrect: formatNumeric4(Number(rule.pointsPerCorrect)),
      pointsPerWrong: formatNumeric4(Number(rule.pointsPerWrong)),
      pointsPerBlank: formatNumeric4(Number(rule.pointsPerBlank)),
      voidPolicy: rule.voidPolicy,
      allowNegativeScore: rule.allowNegativeScore,
      status: summary.pendingCount > 0 ? 'INCOMPLETE' : 'CORRECTED',
      version: 1,
    });

    await tx.insert(examQuestions).values(
      questionRows.map((q) => ({
        id: q.id,
        userId,
        examId,
        questionNumber: q.questionNumber,
        questionType: q.questionType,
        answerState: q.answerState,
        selectedAnswer: q.selectedAnswer,
        officialAnswer: q.officialAnswer,
        isVoid: q.isVoid,
        weight: formatNumeric4(q.weight),
        needsReview: q.answerState === 'MISSING',
        reviewReason: q.answerState === 'MISSING' ? 'Resposta pendente de conferência.' : null,
        additionalInfo: {
          ...(q.isDoubleMark ? { doubleMark: true } : {}),
          classificationState: 'PENDING',
        },
        dataSource: 'MANUAL_ENTRY' as const,
      })),
    );

    await tx.insert(examEvaluations).values({
      id: evaluationId,
      userId,
      examId,
      engineVersion: ASSESSMENT_ENGINE_VERSION,
      examVersion: 1,
      triggerReason: 'PARALLEL_FAST_COMMIT',
      officialAnswersHash,
      scoringSnapshotJson: rule,
      summaryJson: summary,
      detailsSnapshotJson: {
        pairId: reading.id,
        catalogVerified: reading.catalogVerified,
        provisional: reading.provisional,
        divisor,
        sources: profile?.sources ?? [],
        note: profile?.note ?? null,
        ruleConfirmed,
        ruleResolutionStatus: ruleConfirmed ? 'CONFIRMED' : 'PENDING_DISCOVERY',
        rulePendingReason: ruleConfirmed
          ? null
          : 'Regra oficial do edital em verificação — exibindo apenas contagens e aproveitamento simples.',
        originalExamDate: mergedMeta.originalExamDate ?? null,
        bookletVersion: mergedMeta.bookletVersion ?? null,
        choicesCount: reading.choices.length,
        weightsFromCover: Boolean(mergedMeta.weightsFromCover),
        classificationProgress: initialClassificationProgress,
      },
    });
  });

  // Camada 1 imediata: vincula disciplinas oficiais da capa/perfil antes de retornar
  if (mergedMeta.disciplines && mergedMeta.disciplines.length > 0) {
    const qIdByNumber = new Map(questionRows.map((q) => [q.questionNumber, q.id]));
    await applyImmediateExamDisciplines(db, userId, examId, qIdByNumber, mergedMeta.disciplines);
  }

  invalidateTenantExamCache(userId, examId);

  const shouldRunBg = await scheduleEnrichmentForExam(examId, ruleConfirmed);

  return {
    examId,
    evaluationId,
    alreadyCommitted: false,
    persistMs: Math.round((performance.now() - started) * 100) / 100,
    backgroundScheduled: shouldRunBg,
    summary: {
      correct: summary.correctCount,
      wrong: summary.incorrectCount,
      blank: summary.blankCount,
      void: summary.voidCount,
      pending: summary.pendingCount,
      accuracy: summary.overallAccuracyPct,
      score: profile && !summary.pendingCount ? Number(summary.netScoreExact) / divisor : null,
      possible:
        profile && !summary.pendingCount ? Number(summary.maxPossibleScoreExact) / divisor : null,
    },
  };
}
