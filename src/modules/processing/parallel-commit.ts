import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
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
import { examEvaluations, examQuestions, exams } from '@/server/db/schema';
import { extractBackgroundQuestions, getCachedPublicExamBytes } from '@/server/parallel-reader';
import { runAfterResponse } from '@/server/runtime/after';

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
  const takenAt = input.takenAt ?? new Date().toISOString().slice(0, 10);
  const sourceHash = buildAttemptSourceHash(userId, reading, canonicalMarks, takenAt);

  const profile = resolveLocalRule(reading);
  const rule: ScoringRuleConfig & { divisor?: number } = profile?.rule ?? {
    pointsPerCorrect: 1,
    pointsPerWrong: 0,
    pointsPerBlank: 0,
    voidPolicy: 'EXCLUDE_FROM_TOTAL',
    allowNegativeScore: false,
  };
  const divisor = rule.divisor ?? 1;

  // Idempotency check scoped strictly to this user
  const [existingExam] = await db
    .select({ id: exams.id })
    .from(exams)
    .where(and(eq(exams.userId, userId), eq(exams.sourceHash, sourceHash)))
    .limit(1);

  if (existingExam) {
    const [existingEval] = await db
      .select({ id: examEvaluations.id, summaryJson: examEvaluations.summaryJson })
      .from(examEvaluations)
      .where(and(eq(examEvaluations.examId, existingExam.id), eq(examEvaluations.userId, userId)))
      .orderBy(desc(examEvaluations.evaluatedAt))
      .limit(1);
    const rawSummary = (existingEval?.summaryJson ?? {}) as {
      correctCount?: number;
      incorrectCount?: number;
      blankCount?: number;
      voidCount?: number;
      pendingCount?: number;
      overallAccuracyPct?: number | null;
      netScoreExact?: string;
      maxPossibleScoreExact?: string;
    };
    const hasPending = (rawSummary.pendingCount ?? 0) > 0;
    return {
      examId: existingExam.id,
      evaluationId: existingEval?.id ?? '',
      alreadyCommitted: true,
      persistMs: Math.round((performance.now() - started) * 100) / 100,
      backgroundScheduled: false,
      summary: {
        correct: rawSummary.correctCount ?? 0,
        wrong: rawSummary.incorrectCount ?? 0,
        blank: rawSummary.blankCount ?? 0,
        void: rawSummary.voidCount ?? 0,
        pending: rawSummary.pendingCount ?? 0,
        accuracy: rawSummary.overallAccuracyPct ?? null,
        score: profile && !hasPending ? Number(rawSummary.netScoreExact ?? 0) / divisor : null,
        possible:
          profile && !hasPending ? Number(rawSummary.maxPossibleScoreExact ?? 0) / divisor : null,
      },
    };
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
  const examId = randomUUID();
  const evaluationId = randomUUID();
  const officialAnswersHash = buildOfficialAnswersHash(reading);
  const mergedMeta = mergeReadingMetadata(reading, profile?.metadata);
  const examName = (
    input.examName?.trim() || buildExamTitleFromMetadata(reading, mergedMeta)
  ).slice(0, 180);
  const description = buildDescriptionFromMetadata(reading, mergedMeta);
  const ruleConfirmed = Boolean(profile);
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

  const cachedPdf = getCachedPublicExamBytes(reading.id);
  const shouldRunBg =
    input.scheduleBackgroundEnrichment !== false && (Boolean(cachedPdf) || !ruleConfirmed);
  if (shouldRunBg) {
    const bookletId = reading.id;
    const total = reading.answers.length;
    const choices = reading.choices;
    const mode = reading.mode;
    await runAfterResponse(async () => {
      try {
        if (!ruleConfirmed) {
          await discoverOfficialRuleForExam(db, userId, examId);
        }
        if (cachedPdf) {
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
                  eq(examQuestions.examId, examId),
                  eq(examQuestions.userId, userId),
                  eq(examQuestions.questionNumber, item.questionNumber),
                ),
              );
          }
          // Camada 2 persistente: classifica Assunto e Subassunto a partir dos enunciados reais
          await classifyExamQuestionsPersistently(db, userId, examId, {
            maxBatchesPerCall: 6,
          });
        }
        invalidateTenantExamCache(userId, examId);
      } catch (err) {
        console.error(
          '[parallel-commit] Falha em enriquecimento de enunciados/classificação em segundo plano:',
          err,
        );
      }
    });
  }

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
