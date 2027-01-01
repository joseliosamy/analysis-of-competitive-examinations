import 'server-only';
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  ASSESSMENT_ENGINE_VERSION,
  evaluateExamQuestions,
  type ScoringRuleConfig,
  type VoidPolicy,
} from '@/modules/assessment/engine';
import type { AppDatabase } from '@/server/db';
import { examEvaluations, examQuestions, exams, questionClassifications } from '@/server/db/schema';

export type AuditFindingKind =
  | 'VALID'
  | 'PROVISIONAL_TO_FINAL_UPDATE'
  | 'KEY_MISMATCH_WRONG_CARGO'
  | 'DOUBTFUL_ANSWERS_NO_SHEET'
  | 'SUBJECT_MISCLASSIFICATION';

export interface VerifiedKeyEvidence {
  officialAnswersByNumber: Record<number, string | null>;
  voidNumbers?: number[];
  isProvisionalToFinalUpgrade: boolean;
  sourceReason: string;
}

export interface SubjectReclassificationEvidence {
  questionNumber: number;
  newSubjectId: string;
  newTopicNodeId?: string | null;
}

export interface ExamAuditEvidence {
  verifiedKey?: VerifiedKeyEvidence;
  subjectFixes?: SubjectReclassificationEvidence[];
  hasAnswerSheetAvailable?: boolean;
}

export interface ExamAuditDiagnosis {
  examId: string;
  kind: AuditFindingKind;
  indicatorsSuspended: boolean;
  isolatedQuestionNumbers: number[];
  canAutoReevaluate: boolean;
  reason: string;
}

export interface AuditReevaluationResult {
  examId: string;
  applied: boolean;
  idempotentNoOp: boolean;
  preservedOriginalScore: boolean;
  indicatorsSuspended: boolean;
  newEvaluationId: string | null;
  summary: {
    correctCount: number;
    validQuestions: number;
    pendingCount: number;
    overallAccuracyPct: number | null;
    netScore: number | null;
  } | null;
  reason: string;
}

function hashOfficialAnswers(
  rows: Array<{ questionNumber: number; officialAnswer: string | null; isVoid: boolean }>,
): string {
  const canonical = rows
    .slice()
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .map((r) => `${r.questionNumber}:${r.isVoid ? 'X' : (r.officialAnswer ?? '?')}`)
    .join('|');
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Decisão 24 & 25 — Diagnóstico inicial (somente leitura) do histórico de uma conta.
 * Nunca cruza dados entre usuários e nunca altera notas nesta etapa.
 */
export async function diagnoseAccountHistory(
  db: AppDatabase,
  userId: string,
  evidenceByExamId: Record<string, ExamAuditEvidence> = {},
): Promise<ExamAuditDiagnosis[]> {
  const userExams = await db
    .select({
      id: exams.id,
      status: exams.status,
      expectedQuestionCount: exams.expectedQuestionCount,
    })
    .from(exams)
    .where(eq(exams.userId, userId));

  if (userExams.length === 0) return [];

  const examIds = userExams.map((e) => e.id);
  const allQuestions = await db
    .select({
      examId: examQuestions.examId,
      questionNumber: examQuestions.questionNumber,
      answerState: examQuestions.answerState,
      officialAnswer: examQuestions.officialAnswer,
      isVoid: examQuestions.isVoid,
      needsReview: examQuestions.needsReview,
    })
    .from(examQuestions)
    .where(and(eq(examQuestions.userId, userId), inArray(examQuestions.examId, examIds)));

  const questionsByExam = new Map<string, typeof allQuestions>();
  for (const q of allQuestions) {
    const list = questionsByExam.get(q.examId) ?? [];
    list.push(q);
    questionsByExam.set(q.examId, list);
  }

  const findings: ExamAuditDiagnosis[] = [];
  for (const exam of userExams) {
    const qs = questionsByExam.get(exam.id) ?? [];
    const ev = evidenceByExamId[exam.id];

    // 1. Key evidence present: distinguish legitimate provisional->final upgrade from wrong-cargo error
    if (ev?.verifiedKey) {
      const diffs: number[] = [];
      const voidSet = new Set(ev.verifiedKey.voidNumbers ?? []);
      for (const q of qs) {
        const expectedVoid = voidSet.has(q.questionNumber);
        const expectedAns = expectedVoid
          ? null
          : (ev.verifiedKey.officialAnswersByNumber[q.questionNumber] ?? null);
        if (q.isVoid !== expectedVoid || (q.officialAnswer ?? null) !== expectedAns) {
          diffs.push(q.questionNumber);
        }
      }
      if (diffs.length > 0) {
        const mismatchRatio = qs.length > 0 ? diffs.length / qs.length : 0;
        if (ev.verifiedKey.isProvisionalToFinalUpgrade) {
          findings.push({
            examId: exam.id,
            kind: 'PROVISIONAL_TO_FINAL_UPDATE',
            indicatorsSuspended: false,
            isolatedQuestionNumbers: diffs,
            canAutoReevaluate: true,
            reason: `Atualização legítima de gabarito provisório para definitivo (${diffs.length} item(ns)): ${ev.verifiedKey.sourceReason}`,
          });
          continue;
        }
        // High divergence on a non-provisional key indicates wrong cargo/booklet key
        findings.push({
          examId: exam.id,
          kind: 'KEY_MISMATCH_WRONG_CARGO',
          indicatorsSuspended: mismatchRatio >= 0.35,
          isolatedQuestionNumbers: diffs,
          canAutoReevaluate: true,
          reason: `Inconsistência de gabarito detectada (${diffs.length}/${qs.length} itens divergentes): ${ev.verifiedKey.sourceReason}`,
        });
        continue;
      }
    }

    // 2. Doubtful / missing answers without original sheet available (Decisão 25)
    const doubtful = qs
      .filter((q) => q.answerState === 'MISSING' || q.needsReview)
      .map((q) => q.questionNumber)
      .sort((a, b) => a - b);
    if (doubtful.length > 0) {
      const hasSheet = Boolean(ev?.hasAnswerSheetAvailable);
      findings.push({
        examId: exam.id,
        kind: 'DOUBTFUL_ANSWERS_NO_SHEET',
        indicatorsSuspended: false,
        isolatedQuestionNumbers: doubtful,
        canAutoReevaluate: false,
        reason: hasSheet
          ? `${doubtful.length} marcação(ões) pendente(s) aguardando conferência no recorte.`
          : `${doubtful.length} marcação(ões) duvidosa(s) isolada(s) sem cartão disponível; respostas originais preservadas.`,
      });
      continue;
    }

    // 3. Subject-only misclassification (score remains untouched)
    if (ev?.subjectFixes && ev.subjectFixes.length > 0) {
      findings.push({
        examId: exam.id,
        kind: 'SUBJECT_MISCLASSIFICATION',
        indicatorsSuspended: false,
        isolatedQuestionNumbers: ev.subjectFixes.map((f) => f.questionNumber),
        canAutoReevaluate: true,
        reason: `Reclassificação de matéria em ${ev.subjectFixes.length} questão(ões) sem alteração de pontuação.`,
      });
      continue;
    }

    findings.push({
      examId: exam.id,
      kind: 'VALID',
      indicatorsSuspended: false,
      isolatedQuestionNumbers: [],
      canAutoReevaluate: false,
      reason: 'Tentativa consistente; nenhuma revisão necessária.',
    });
  }

  return findings;
}

/**
 * Decisão 24 & 25 — Aplica revisão validada de forma idempotente, preservando histórico,
 * respostas originais e motivo da mudança, sem duplicar tentativas.
 */
export async function applyValidatedHistoryAudit(
  db: AppDatabase,
  userId: string,
  input: {
    examId: string;
    evidence: ExamAuditEvidence;
    validationPassed: boolean;
    reason: string;
  },
): Promise<AuditReevaluationResult> {
  // Ownership check strictly scoped by userId (anti-IDOR)
  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, input.examId), eq(exams.userId, userId)))
    .limit(1);

  if (!exam) {
    throw new Error('Tentativa não encontrada para esta conta.');
  }

  // If validation failed, NEVER overwrite the previous score or indicators (Decisão 24)
  if (!input.validationPassed) {
    return {
      examId: exam.id,
      applied: false,
      idempotentNoOp: false,
      preservedOriginalScore: true,
      indicatorsSuspended: false,
      newEvaluationId: null,
      summary: null,
      reason: `Validação falhou; nota anterior preservada (${input.reason}).`,
    };
  }

  const questions = await db
    .select()
    .from(examQuestions)
    .where(and(eq(examQuestions.examId, exam.id), eq(examQuestions.userId, userId)));

  // Case A: Subject-only reclassification -> NEVER alter score or create a new evaluation
  if (!input.evidence.verifiedKey && input.evidence.subjectFixes?.length) {
    const byNum = new Map(questions.map((q) => [q.questionNumber, q]));
    let changed = false;
    await db.transaction(async (tx) => {
      for (const fix of input.evidence.subjectFixes ?? []) {
        const q = byNum.get(fix.questionNumber);
        if (!q) continue;
        const [existing] = await tx
          .select()
          .from(questionClassifications)
          .where(
            and(
              eq(questionClassifications.examQuestionId, q.id),
              eq(questionClassifications.userId, userId),
              eq(questionClassifications.isPrimary, true),
            ),
          )
          .limit(1);

        if (
          existing &&
          existing.subjectId === fix.newSubjectId &&
          (existing.topicNodeId ?? null) === (fix.newTopicNodeId ?? null)
        ) {
          continue;
        }
        changed = true;
        if (existing) {
          await tx
            .update(questionClassifications)
            .set({
              subjectId: fix.newSubjectId,
              topicNodeId: fix.newTopicNodeId ?? null,
            })
            .where(eq(questionClassifications.id, existing.id));
        } else {
          await tx.insert(questionClassifications).values({
            userId,
            examQuestionId: q.id,
            subjectId: fix.newSubjectId,
            topicNodeId: fix.newTopicNodeId ?? null,
            isPrimary: true,
          });
        }
      }
    });

    return {
      examId: exam.id,
      applied: changed,
      idempotentNoOp: !changed,
      preservedOriginalScore: true,
      indicatorsSuspended: false,
      newEvaluationId: null,
      summary: null,
      reason: changed
        ? `Matéria reclassificada sem alteração de nota (${input.reason}).`
        : 'Classificação já está atualizada (idempotente).',
    };
  }

  // Case B: Verified key update (provisional->final or corrected key)
  if (!input.evidence.verifiedKey) {
    return {
      examId: exam.id,
      applied: false,
      idempotentNoOp: true,
      preservedOriginalScore: true,
      indicatorsSuspended: false,
      newEvaluationId: null,
      summary: null,
      reason: 'Sem evidência de revisão de gabarito para aplicar.',
    };
  }

  const voidSet = new Set(input.evidence.verifiedKey.voidNumbers ?? []);
  const updatedRows = questions.map((q) => {
    const isVoid = voidSet.has(q.questionNumber);
    const officialAnswer = isVoid
      ? null
      : (input.evidence.verifiedKey!.officialAnswersByNumber[q.questionNumber] ?? q.officialAnswer);
    return { ...q, isVoid, officialAnswer };
  });

  const newHash = hashOfficialAnswers(updatedRows);
  const [latestEval] = await db
    .select()
    .from(examEvaluations)
    .where(and(eq(examEvaluations.examId, exam.id), eq(examEvaluations.userId, userId)))
    .orderBy(desc(examEvaluations.examVersion), desc(examEvaluations.evaluatedAt))
    .limit(1);

  // Idempotency guard: if latest evaluation already matches this exact official answers hash, no-op!
  if (latestEval && latestEval.officialAnswersHash === newHash) {
    const prevSummary = latestEval.summaryJson as {
      correctCount: number;
      validQuestions: number;
      pendingCount: number;
      overallAccuracyPct: number | null;
      netScore: number | null;
    };
    return {
      examId: exam.id,
      applied: false,
      idempotentNoOp: true,
      preservedOriginalScore: true,
      indicatorsSuspended: false,
      newEvaluationId: latestEval.id,
      summary: prevSummary,
      reason: 'Auditoria já aplicada para este gabarito (sem duplicação).',
    };
  }

  const rule: ScoringRuleConfig = {
    pointsPerCorrect: exam.pointsPerCorrect,
    pointsPerWrong: exam.pointsPerWrong,
    pointsPerBlank: exam.pointsPerBlank,
    voidPolicy: exam.voidPolicy as VoidPolicy,
    allowNegativeScore: exam.allowNegativeScore,
  };

  const evalOutput = evaluateExamQuestions(
    updatedRows.map((q) => ({
      id: q.id,
      questionNumber: q.questionNumber,
      questionType: q.questionType === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
      answerState:
        q.answerState === 'ANSWERED' || q.answerState === 'BLANK' ? q.answerState : 'MISSING',
      selectedAnswer: q.selectedAnswer,
      officialAnswer: q.officialAnswer,
      isVoid: q.isVoid,
      voidCustomPoints: q.voidCustomPoints,
      weight: q.weight,
    })),
    rule,
  );

  const nextVersion = Math.max(exam.version + 1, (latestEval?.examVersion ?? 0) + 1);
  const triggerReason = input.evidence.verifiedKey.isProvisionalToFinalUpgrade
    ? `AUDIT_PROVISIONAL_TO_FINAL:${input.reason}`
    : `AUDIT_KEY_CORRECTION:${input.reason}`;

  let insertedEvalId = '';
  await db.transaction(async (tx) => {
    for (const row of updatedRows) {
      await tx
        .update(examQuestions)
        .set({
          officialAnswer: row.officialAnswer,
          isVoid: row.isVoid,
          updatedAt: new Date(),
        })
        .where(and(eq(examQuestions.id, row.id), eq(examQuestions.userId, userId)));
    }

    await tx
      .update(exams)
      .set({ version: nextVersion, updatedAt: new Date() })
      .where(and(eq(exams.id, exam.id), eq(exams.userId, userId)));

    const [created] = await tx
      .insert(examEvaluations)
      .values({
        userId,
        examId: exam.id,
        engineVersion: ASSESSMENT_ENGINE_VERSION,
        examVersion: nextVersion,
        triggerReason,
        officialAnswersHash: newHash,
        scoringSnapshotJson: rule,
        summaryJson: evalOutput.summary,
        detailsSnapshotJson: {
          auditReason: input.reason,
          sourceReason: input.evidence.verifiedKey!.sourceReason,
          isProvisionalToFinalUpgrade: input.evidence.verifiedKey!.isProvisionalToFinalUpgrade,
          previousEvaluationId: latestEval?.id ?? null,
        },
      })
      .returning({ id: examEvaluations.id });
    insertedEvalId = created?.id ?? '';
  });

  const hasPending = evalOutput.summary.pendingCount > 0;
  return {
    examId: exam.id,
    applied: true,
    idempotentNoOp: false,
    preservedOriginalScore: false,
    indicatorsSuspended: false,
    newEvaluationId: insertedEvalId,
    summary: {
      correctCount: evalOutput.summary.correctCount,
      validQuestions: evalOutput.summary.validQuestions,
      pendingCount: evalOutput.summary.pendingCount,
      overallAccuracyPct: evalOutput.summary.overallAccuracyPct,
      netScore: hasPending ? null : evalOutput.summary.netScore,
    },
    reason: `Nova avaliação v${nextVersion} validada e gravada preservando o histórico anterior.`,
  };
}

export type CropCleanupState =
  'ACTIVE' | 'CLEANUP_SCHEDULED' | 'CLEANUP_CONFIRMED' | 'CLEANUP_FAILED_RETRY_PENDING';

export interface CropStorageAdapter {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

interface StoredCropMeta {
  userId: string;
  attemptId: string;
  storageKey: string;
  state: CropCleanupState;
}

/**
 * Decisão 26 — Gerenciador isolado de recortes privados de auditoria por conta e tentativa.
 * - Impede acesso cruzado entre contas (anti-IDOR).
 * - Distingue limpeza agendada de limpeza confirmada.
 * - Impede que uma tarefa atrasada recrie recortes após a exclusão definitiva da tentativa.
 * - Reexecuta remoções que falharam em uma nova tentativa de limpeza.
 */
export class PrivateAuditCropManager {
  private readonly records = new Map<string, StoredCropMeta>();
  private readonly deletedAttempts = new Set<string>();

  constructor(private readonly storage: CropStorageAdapter) {}

  private keyFor(attemptId: string) {
    return attemptId;
  }

  async savePrivateCrop(input: {
    userId: string;
    attemptId: string;
    sanitizedCropBytes: Buffer;
  }): Promise<{ saved: boolean; storageKey: string | null; reason?: string }> {
    if (this.deletedAttempts.has(input.attemptId)) {
      return {
        saved: false,
        storageKey: null,
        reason:
          'Tentativa já excluída definitivamente; tarefa atrasada impedida de recriar recorte.',
      };
    }
    const storageKey = `private-crops/${input.userId}/${input.attemptId}/grid-crop.png`;
    await this.storage.put(storageKey, input.sanitizedCropBytes);
    this.records.set(this.keyFor(input.attemptId), {
      userId: input.userId,
      attemptId: input.attemptId,
      storageKey,
      state: 'ACTIVE',
    });
    return { saved: true, storageKey };
  }

  async readPrivateCrop(userId: string, attemptId: string): Promise<Buffer | null> {
    const meta = this.records.get(this.keyFor(attemptId));
    if (!meta || meta.userId !== userId || meta.state !== 'ACTIVE') {
      return null;
    }
    return this.storage.get(meta.storageKey);
  }

  async deleteAttemptCrops(
    userId: string,
    attemptId: string,
  ): Promise<{ state: CropCleanupState }> {
    const meta = this.records.get(this.keyFor(attemptId));
    if (meta && meta.userId !== userId) {
      throw new Error('Acesso negado ao recorte de outra conta.');
    }
    // Tombstone immediately so late background tasks cannot recreate the crop
    this.deletedAttempts.add(attemptId);
    if (!meta) {
      return { state: 'CLEANUP_CONFIRMED' };
    }
    meta.state = 'CLEANUP_SCHEDULED';
    try {
      await this.storage.delete(meta.storageKey);
      meta.state = 'CLEANUP_CONFIRMED';
      return { state: 'CLEANUP_CONFIRMED' };
    } catch {
      meta.state = 'CLEANUP_FAILED_RETRY_PENDING';
      return { state: 'CLEANUP_FAILED_RETRY_PENDING' };
    }
  }

  async retryPendingCleanups(): Promise<{ cleaned: number; remaining: number }> {
    let cleaned = 0;
    let remaining = 0;
    for (const meta of this.records.values()) {
      if (meta.state !== 'CLEANUP_FAILED_RETRY_PENDING') continue;
      try {
        await this.storage.delete(meta.storageKey);
        meta.state = 'CLEANUP_CONFIRMED';
        cleaned++;
      } catch {
        remaining++;
      }
    }
    return { cleaned, remaining };
  }

  getCleanupState(attemptId: string): CropCleanupState | null {
    return this.records.get(this.keyFor(attemptId))?.state ?? null;
  }
}
