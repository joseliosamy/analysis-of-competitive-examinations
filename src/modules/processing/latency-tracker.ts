export type CorrectionExecutionPath =
  | 'CATALOG_REUSE'
  | 'BROWSER'
  | 'SERVER'
  | 'HYBRID_HANDOFF';

export interface LatencyBreakdown {
  receiveMs?: number;
  identifyMs?: number;
  extractExamMs?: number;
  extractKeyMs?: number;
  extractAnswersMs?: number;
  workerWaitMs?: number;
  scoringRuleMs?: number;
  doubtCheckMs?: number;
  aiScoringRuleMs?: number;
  aiRecoveryMs?: number;
  aiClassificationMs?: number;
  evaluateMs?: number;
  persistMs?: number;
  timeToCardOpenMs?: number;
  timeToScoreMs?: number;
  timeToReviewPromptMs?: number;
  timeFromReviewToFinalScoreMs?: number;
  executionPath?: CorrectionExecutionPath;
  handoffReason?: string | null;
  aiCallsInScorePath?: number;
  ocrApplied?: boolean;
  exceeded8s?: boolean;
  startedAtIso?: string;
  answersSubmittedAtIso?: string | null;
  scoreReadyAtIso?: string | null;
  reviewPromptedAtIso?: string | null;
}

export class LatencyTracker {
  private readonly startedAtMs: number;
  private readonly marks = new Map<string, number>();
  private readonly breakdown: LatencyBreakdown;

  constructor(startedAtMs: number = Date.now()) {
    this.startedAtMs = startedAtMs;
    this.breakdown = {
      startedAtIso: new Date(startedAtMs).toISOString(),
      aiCallsInScorePath: 0,
      ocrApplied: false,
      exceeded8s: false,
    };
  }

  async measure<T>(
    phase: keyof Pick<
      LatencyBreakdown,
      | 'receiveMs'
      | 'identifyMs'
      | 'extractExamMs'
      | 'extractKeyMs'
      | 'extractAnswersMs'
      | 'workerWaitMs'
      | 'scoringRuleMs'
      | 'doubtCheckMs'
      | 'aiScoringRuleMs'
      | 'aiRecoveryMs'
      | 'aiClassificationMs'
      | 'evaluateMs'
      | 'persistMs'
    >,
    fn: () => Promise<T>,
  ): Promise<T> {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      const elapsed = Math.max(0, Math.round(performance.now() - t0));
      this.breakdown[phase] = (this.breakdown[phase] ?? 0) + elapsed;
    }
  }

  recordDuration(
    phase: keyof Pick<
      LatencyBreakdown,
      | 'receiveMs'
      | 'identifyMs'
      | 'extractExamMs'
      | 'extractKeyMs'
      | 'extractAnswersMs'
      | 'workerWaitMs'
      | 'scoringRuleMs'
      | 'doubtCheckMs'
      | 'aiScoringRuleMs'
      | 'aiRecoveryMs'
      | 'aiClassificationMs'
      | 'evaluateMs'
      | 'persistMs'
      | 'timeToCardOpenMs'
      | 'timeToScoreMs'
      | 'timeToReviewPromptMs'
      | 'timeFromReviewToFinalScoreMs'
    >,
    ms: number,
  ): void {
    this.breakdown[phase] = Math.max(0, Math.round(ms));
  }

  mark(name: string): void {
    this.marks.set(name, Date.now());
  }

  incrementAiCalls(delta = 1): void {
    this.breakdown.aiCallsInScorePath = (this.breakdown.aiCallsInScorePath ?? 0) + delta;
  }

  setOcrApplied(applied: boolean): void {
    if (applied) this.breakdown.ocrApplied = true;
  }

  setExecutionPath(path: CorrectionExecutionPath, handoffReason?: string | null): void {
    this.breakdown.executionPath = path;
    if (handoffReason !== undefined) {
      this.breakdown.handoffReason = handoffReason;
    }
  }

  markCardOpen(nowMs: number = Date.now()): void {
    if (this.breakdown.timeToCardOpenMs === undefined) {
      this.breakdown.timeToCardOpenMs = Math.max(0, nowMs - this.startedAtMs);
    }
  }

  markAnswersSubmitted(nowMs: number = Date.now()): void {
    this.breakdown.answersSubmittedAtIso = new Date(nowMs).toISOString();
    this.marks.set('answersSubmitted', nowMs);
  }

  markReviewPrompted(nowMs: number = Date.now()): void {
    const base = this.marks.get('answersSubmitted') ?? this.startedAtMs;
    this.breakdown.reviewPromptedAtIso = new Date(nowMs).toISOString();
    this.breakdown.timeToReviewPromptMs = Math.max(0, nowMs - base);
    this.marks.set('reviewPrompted', nowMs);
  }

  markScoreReady(nowMs: number = Date.now()): void {
    const base = this.marks.get('answersSubmitted') ?? this.startedAtMs;
    const total = Math.max(0, nowMs - base);
    this.breakdown.scoreReadyAtIso = new Date(nowMs).toISOString();
    this.breakdown.timeToScoreMs = total;
    this.breakdown.exceeded8s = total > 8000;
    const reviewBase = this.marks.get('reviewPrompted');
    if (reviewBase !== undefined) {
      this.breakdown.timeFromReviewToFinalScoreMs = Math.max(0, nowMs - reviewBase);
    }
  }

  snapshot(): LatencyBreakdown {
    const elapsed = Math.max(0, Date.now() - this.startedAtMs);
    return {
      ...this.breakdown,
      exceeded8s: this.breakdown.exceeded8s || elapsed > 8000,
    };
  }
}
