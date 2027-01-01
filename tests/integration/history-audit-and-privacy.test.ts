import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyValidatedHistoryAudit,
  diagnoseAccountHistory,
  PrivateAuditCropManager,
  type CropStorageAdapter,
} from '@/modules/history/audit-service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  examEvaluations,
  examQuestions,
  exams,
  questionClassifications,
  subjects,
  users,
} from '@/server/db/schema';

describe('Auditoria de Histórico, Isolamento Seletivo e Recortes Privados (Decisões 24, 25 e 26)', () => {
  let closeDb: () => Promise<void>;
  let db: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'];
  const userA = randomUUID();
  const userB = randomUUID();
  const subjPortId = randomUUID();
  const subjDirId = randomUUID();

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.db;
    closeDb = isolated.close;

    await db.insert(users).values([
      {
        id: userA,
        name: 'Candidata A',
        email: 'a@example.com',
        emailVerified: true,
        role: 'USER',
        accountStatus: 'ACTIVE',
      },
      {
        id: userB,
        name: 'Candidato B',
        email: 'b@example.com',
        emailVerified: true,
        role: 'USER',
        accountStatus: 'ACTIVE',
      },
    ]);

    await db.insert(subjects).values([
      {
        id: subjPortId,
        userId: userA,
        name: 'Português',
        normalizedName: 'portugues',
      },
      {
        id: subjDirId,
        userId: userA,
        name: 'Direito Constitucional',
        normalizedName: 'direito constitucional',
      },
    ]);
  });

  afterAll(async () => {
    await closeDb();
  });

  async function seedExam(opts: {
    userId: string;
    name: string;
    answers: Array<{
      n: number;
      selected: string | null;
      answerState: 'ANSWERED' | 'BLANK' | 'MISSING';
      official: string | null;
      isVoid?: boolean;
      needsReview?: boolean;
      subjectId?: string;
    }>;
  }) {
    const examId = randomUUID();
    await db.insert(exams).values({
      id: examId,
      userId: opts.userId,
      name: opts.name,
      takenAt: '2026-05-10',
      evaluationMode: 'MULTIPLE_CHOICE',
      pointsPerCorrect: '1.0000',
      pointsPerWrong: '0.0000',
      pointsPerBlank: '0.0000',
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: false,
      status: 'CORRECTED',
      version: 1,
    });

    for (const q of opts.answers) {
      const qId = randomUUID();
      await db.insert(examQuestions).values({
        id: qId,
        userId: opts.userId,
        examId,
        questionNumber: q.n,
        questionType: 'MULTIPLE_CHOICE',
        answerState: q.answerState,
        selectedAnswer: q.selected,
        officialAnswer: q.official,
        isVoid: q.isVoid ?? false,
        needsReview: q.needsReview ?? false,
        dataSource: 'MANUAL_ENTRY',
      });
      if (q.subjectId) {
        await db.insert(questionClassifications).values({
          userId: opts.userId,
          examQuestionId: qId,
          subjectId: q.subjectId,
          isPrimary: true,
        });
      }
    }

    await db.insert(examEvaluations).values({
      userId: opts.userId,
      examId,
      engineVersion: '1.0.0',
      examVersion: 1,
      triggerReason: 'INITIAL_COMMIT',
      officialAnswersHash: 'initial-hash-' + examId,
      scoringSnapshotJson: { pointsPerCorrect: 1 },
      summaryJson: {
        correctCount: 1,
        validQuestions: opts.answers.length,
        pendingCount: 0,
        overallAccuracyPct: 50,
        netScore: 1,
      },
    });

    return examId;
  }

  it('diagnostica tentativa válida, troca provisório->definitivo, gabarito de outro cargo, dúvida sem cartão e isolamento entre contas', async () => {
    const validId = await seedExam({
      userId: userA,
      name: 'Prova Válida',
      answers: [
        { n: 1, selected: 'A', answerState: 'ANSWERED', official: 'A', subjectId: subjPortId },
        { n: 2, selected: 'B', answerState: 'ANSWERED', official: 'C', subjectId: subjPortId },
      ],
    });

    const wrongCargoId = await seedExam({
      userId: userA,
      name: 'Prova Gabarito Outro Cargo',
      answers: [
        { n: 1, selected: 'A', answerState: 'ANSWERED', official: 'D' },
        { n: 2, selected: 'B', answerState: 'ANSWERED', official: 'E' },
      ],
    });

    const noSheetDoubtId = await seedExam({
      userId: userA,
      name: 'Prova Sem Cartão Com Dúvida',
      answers: [
        { n: 1, selected: 'A', answerState: 'ANSWERED', official: 'A' },
        { n: 2, selected: null, answerState: 'MISSING', official: 'B', needsReview: true },
      ],
    });

    const userBExamId = await seedExam({
      userId: userB,
      name: 'Prova Exclusiva Usuário B',
      answers: [{ n: 1, selected: 'A', answerState: 'ANSWERED', official: 'A' }],
    });

    const diagnosis = await diagnoseAccountHistory(db, userA, {
      [wrongCargoId]: {
        verifiedKey: {
          officialAnswersByNumber: { 1: 'A', 2: 'B' },
          isProvisionalToFinalUpgrade: false,
          sourceReason: 'Caderno B02 conferido contra gabarito correto',
        },
      },
      [noSheetDoubtId]: { hasAnswerSheetAvailable: false },
    });

    // Strict account isolation: User B's exam never appears in User A's audit
    expect(diagnosis.map((d) => d.examId)).not.toContain(userBExamId);
    expect(diagnosis.find((d) => d.examId === validId)?.kind).toBe('VALID');
    expect(diagnosis.find((d) => d.examId === wrongCargoId)).toMatchObject({
      kind: 'KEY_MISMATCH_WRONG_CARGO',
      indicatorsSuspended: true,
      isolatedQuestionNumbers: [1, 2],
    });
    expect(diagnosis.find((d) => d.examId === noSheetDoubtId)).toMatchObject({
      kind: 'DOUBTFUL_ANSWERS_NO_SHEET',
      isolatedQuestionNumbers: [2],
      canAutoReevaluate: false,
    });

    // Legitimate provisional -> final upgrade is distinguished from processing error
    const provDiag = await diagnoseAccountHistory(db, userA, {
      [validId]: {
        verifiedKey: {
          officialAnswersByNumber: { 1: 'A', 2: 'B' },
          isProvisionalToFinalUpgrade: true,
          sourceReason: 'Publicação do gabarito definitivo após recursos',
        },
      },
    });
    expect(provDiag.find((d) => d.examId === validId)?.kind).toBe('PROVISIONAL_TO_FINAL_UPDATE');

    // Failed validation MUST NOT overwrite previous score
    const rejected = await applyValidatedHistoryAudit(db, userA, {
      examId: wrongCargoId,
      validationPassed: false,
      reason: 'Divergência sem confirmação documental',
      evidence: {
        verifiedKey: {
          officialAnswersByNumber: { 1: 'A', 2: 'B' },
          isProvisionalToFinalUpgrade: false,
          sourceReason: 'Inconclusivo',
        },
      },
    });
    expect(rejected.applied).toBe(false);
    expect(rejected.preservedOriginalScore).toBe(true);

    // Validated re-evaluation updates score, preserves v1 history, and is 100% idempotent on repeat
    const firstApply = await applyValidatedHistoryAudit(db, userA, {
      examId: wrongCargoId,
      validationPassed: true,
      reason: 'Gabarito oficial do cargo B02 validado',
      evidence: {
        verifiedKey: {
          officialAnswersByNumber: { 1: 'A', 2: 'B' },
          isProvisionalToFinalUpgrade: false,
          sourceReason: 'Edital INSS 2012 B02',
        },
      },
    });
    expect(firstApply.applied).toBe(true);
    expect(firstApply.summary?.netScore).toBe(2);
    expect(firstApply.summary?.overallAccuracyPct).toBe(100);

    const repeatApply = await applyValidatedHistoryAudit(db, userA, {
      examId: wrongCargoId,
      validationPassed: true,
      reason: 'Repetição de auditoria',
      evidence: {
        verifiedKey: {
          officialAnswersByNumber: { 1: 'A', 2: 'B' },
          isProvisionalToFinalUpgrade: false,
          sourceReason: 'Edital INSS 2012 B02',
        },
      },
    });
    expect(repeatApply.applied).toBe(false);
    expect(repeatApply.idempotentNoOp).toBe(true);

    // Preserved v1 + created v2, zero duplicate exams
    const evalRows = await db
      .select()
      .from(examEvaluations)
      .where(and(eq(examEvaluations.examId, wrongCargoId), eq(examEvaluations.userId, userA)));
    expect(evalRows).toHaveLength(2);

    // Subject-only reclassification preserves score completely
    const subjFix = await applyValidatedHistoryAudit(db, userA, {
      examId: validId,
      validationPassed: true,
      reason: 'Ajuste de disciplina Q1',
      evidence: {
        subjectFixes: [{ questionNumber: 1, newSubjectId: subjDirId }],
      },
    });
    expect(subjFix.applied).toBe(true);
    expect(subjFix.preservedOriginalScore).toBe(true);
    const validEvalsAfter = await db
      .select()
      .from(examEvaluations)
      .where(eq(examEvaluations.examId, validId));
    expect(validEvalsAfter).toHaveLength(1); // Score evaluation untouched!

    // Anti-IDOR: User B cannot apply audit to User A's attempt
    await expect(
      applyValidatedHistoryAudit(db, userB, {
        examId: validId,
        validationPassed: true,
        reason: 'Tentativa cruzada',
        evidence: {},
      }),
    ).rejects.toThrow();
  });

  it('isola recortes privados por conta, impede recriação tardia e reexecuta limpeza após falha (Decisão 26)', async () => {
    const store = new Map<string, Buffer>();
    let failDeleteOnce = true;
    const storage: CropStorageAdapter = {
      async put(k, b) {
        store.set(k, b);
      },
      async get(k) {
        return store.get(k) ?? null;
      },
      async delete(k) {
        if (failDeleteOnce) {
          failDeleteOnce = false;
          throw new Error('Falha transitória de I/O no storage');
        }
        store.delete(k);
      },
    };

    const mgr = new PrivateAuditCropManager(storage);
    const attemptId = randomUUID();
    const saved = await mgr.savePrivateCrop({
      userId: userA,
      attemptId,
      sanitizedCropBytes: Buffer.from('clean-grid-png'),
    });
    expect(saved.saved).toBe(true);

    // User A can read; User B CANNOT read or delete
    expect((await mgr.readPrivateCrop(userA, attemptId))?.toString()).toBe('clean-grid-png');
    expect(await mgr.readPrivateCrop(userB, attemptId)).toBeNull();
    await expect(mgr.deleteAttemptCrops(userB, attemptId)).rejects.toThrow();

    // First delete hits transient storage error -> marks CLEANUP_FAILED_RETRY_PENDING
    const firstDel = await mgr.deleteAttemptCrops(userA, attemptId);
    expect(firstDel.state).toBe('CLEANUP_FAILED_RETRY_PENDING');
    expect(await mgr.readPrivateCrop(userA, attemptId)).toBeNull();

    // Late background task CANNOT recreate crop for already-deleted attempt
    const lateWrite = await mgr.savePrivateCrop({
      userId: userA,
      attemptId,
      sanitizedCropBytes: Buffer.from('late-crop'),
    });
    expect(lateWrite.saved).toBe(false);

    // Retry pass confirms deletion
    const retry = await mgr.retryPendingCleanups();
    expect(retry).toEqual({ cleaned: 1, remaining: 0 });
    expect(mgr.getCleanupState(attemptId)).toBe('CLEANUP_CONFIRMED');
    expect(store.size).toBe(0);
  });
});
