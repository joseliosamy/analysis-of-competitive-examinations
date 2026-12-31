import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { identifyExamMatch, listSelectableCatalogExams } from '@/modules/processing/catalog-matcher';
import { persistExamSourceToQb, sha256Hex } from '@/modules/processing/qb-persistence';
import {
  AiQuotaExhaustedError,
  CommitBlockedError,
  ProcessingJobService,
} from '@/modules/processing/service';
import {
  computeContentHash,
  computeContextHash,
  lookupVerifiedAnalysis,
  storeAiAnalysis,
} from '@/modules/processing/verified-ai-cache';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { UsageTelemetryService } from '@/modules/usage/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { aiQuotaReservations, exams, integrationLimitsConfig, users } from '@/server/db/schema';
import type { StorageProvider } from '@/server/storage/types';

function createMemoryStorage(): StorageProvider {
  const store = new Map<string, Buffer>();
  return {
    providerName: 'LOCAL',
    createPresignedUploadUrl: async ({ key, contentType }) => ({
      key,
      uploadUrl: `/mock/${key}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      expiresInSeconds: 900,
    }),
    putObject: async ({ key, body }) => {
      store.set(key, body);
    },
    getObject: async (key) => {
      const val = store.get(key);
      if (!val) throw new Error(`Missing key: ${key}`);
      return val;
    },
    deleteObject: async (key) => {
      store.delete(key);
    },
    exists: async (key) => store.has(key),
  };
}

function makeSyntheticWorker(config: {
  board: 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP';
  mode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  count: number;
  voidQuestions?: number[];
  omrUnreadable?: number[];
  coverRule?: {
    correct: number;
    wrong: number;
    blank: number;
    void_policy: string;
    allow_negative: boolean;
    evidence: string;
  };
  simulatedDelayMs?: number;
}): ExtractorWorkerClient {
  const voidSet = new Set(config.voidQuestions ?? []);
  const unreadableSet = new Set(config.omrUnreadable ?? []);
  const delay = async () => {
    if (config.simulatedDelayMs && config.simulatedDelayMs > 0) {
      await new Promise((r) => setTimeout(r, config.simulatedDelayMs));
    }
  };

  return {
    extractExam: async () => {
      await delay();
      return {
        ok: true,
        board: config.board,
        evaluation_mode: config.mode,
        metadata: {
          banca: config.board,
          titulo: `Prova ${config.board} ${config.count}Q`,
          ano: 2025,
          expected_questions_from_cover: config.count,
          ...(config.coverRule ? { scoring_rule: config.coverRule } : {}),
        },
        questions: Array.from({ length: config.count }, (_, idx) => {
          const n = idx + 1;
          return {
            n,
            t: config.mode,
            s: `Enunciado completo da questão ${n} (${config.board}).`,
            a:
              config.mode === 'SINGLE_CHOICE'
                ? [
                    ['A', 'Alternativa A'],
                    ['B', 'Alternativa B'],
                    ['C', 'Alternativa C'],
                    ['D', 'Alternativa D'],
                    ['E', 'Alternativa E'],
                  ]
                : null,
            p: [Math.ceil(n / 15)],
            m: [],
          };
        }),
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        warnings: [],
      };
    },
    extractKey: async () => {
      await delay();
      return {
        ok: true,
        board: config.board,
        evaluation_mode: config.mode,
        version_type: 'FINAL',
        items: Array.from({ length: config.count }, (_, idx) => {
          const n = idx + 1;
          if (voidSet.has(n)) return { n, status: 'VOID', value: null };
          const value =
            config.mode === 'TRUE_FALSE'
              ? n % 2 === 1
                ? 'TRUE'
                : 'FALSE'
              : (['A', 'B', 'C', 'D', 'E'][idx % 5] ?? 'A');
          return { n, status: 'FINAL', value };
        }),
        void_numbers: Array.from(voidSet),
        warnings: [],
      };
    },
    extractOmr: async () => {
      await delay();
      return {
        ok: true,
        omr_failed: false,
        reason: null,
        items: Array.from({ length: config.count }, (_, idx) => {
          const n = idx + 1;
          if (unreadableSet.has(n)) {
            return { n, status: 'UNREADABLE' as const, value: null, confidence: 0.2, highlight_check: null };
          }
          if (n % 10 === 0) {
            return { n, status: 'BLANK' as const, value: null, confidence: 0.96, highlight_check: null };
          }
          const value =
            config.mode === 'TRUE_FALSE'
              ? n % 2 === 1
                ? 'TRUE'
                : 'FALSE'
              : (['A', 'B', 'C', 'D', 'E'][idx % 5] ?? 'A');
          return { n, status: 'ANSWERED' as const, value, confidence: 0.95, highlight_check: null };
        }),
        crops: Array.from(unreadableSet).map((n) => ({
          questionNumber: n,
          reason: 'UNREADABLE' as const,
          confidence: 0.2,
        })),
      };
    },
  };
}

describe('Plano de Latência — Benchmark >= 20 amostras, Dúvidas, Cache Verificado, Cota Atômica e Isolamento', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'Candidato A', email: 'latency-a@test.local', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'Candidato B', email: 'latency-b@test.local', role: 'USER' })
      .returning();
    userAId = uA!.id;
    userBId = uB!.id;
  });

  afterAll(async () => {
    await handle.close();
  });

  it('executa 20 correções representativas <= 120 questões (Cebraspe, FGV, FCC, Vunesp) com >= 95% abaixo de 8s e 0 chamadas à IA', async () => {
    const scenarios: Array<{
      label: string;
      board: 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP';
      mode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
      count: number;
      inputMode: 'TEXT' | 'OMR' | 'MANUAL';
      voids: number[];
      customRule?: boolean;
    }> = [
      { label: 'Cebraspe 120Q OMR', board: 'CEBRASPE', mode: 'TRUE_FALSE', count: 120, inputMode: 'OMR', voids: [28, 32] },
      { label: 'Cebraspe 120Q TEXT', board: 'CEBRASPE', mode: 'TRUE_FALSE', count: 120, inputMode: 'TEXT', voids: [10] },
      { label: 'Cebraspe 60Q MANUAL', board: 'CEBRASPE', mode: 'TRUE_FALSE', count: 60, inputMode: 'MANUAL', voids: [] },
      { label: 'Cebraspe 50Q Regra Própria', board: 'CEBRASPE', mode: 'TRUE_FALSE', count: 50, inputMode: 'TEXT', voids: [5], customRule: true },
      { label: 'Cebraspe 20Q Gabarito Curto', board: 'CEBRASPE', mode: 'TRUE_FALSE', count: 20, inputMode: 'TEXT', voids: [] },
      { label: 'FGV 100Q TEXT', board: 'FGV', mode: 'SINGLE_CHOICE', count: 100, inputMode: 'TEXT', voids: [12, 44] },
      { label: 'FGV 80Q MANUAL', board: 'FGV', mode: 'SINGLE_CHOICE', count: 80, inputMode: 'MANUAL', voids: [3] },
      { label: 'FGV 120Q TEXT', board: 'FGV', mode: 'SINGLE_CHOICE', count: 120, inputMode: 'TEXT', voids: [] },
      { label: 'FGV 50Q Regra Própria', board: 'FGV', mode: 'SINGLE_CHOICE', count: 50, inputMode: 'TEXT', voids: [], customRule: true },
      { label: 'FGV 30Q TEXT', board: 'FGV', mode: 'SINGLE_CHOICE', count: 30, inputMode: 'TEXT', voids: [1] },
      { label: 'FCC 100Q TEXT', board: 'FCC', mode: 'SINGLE_CHOICE', count: 100, inputMode: 'TEXT', voids: [7] },
      { label: 'FCC 60Q MANUAL', board: 'FCC', mode: 'SINGLE_CHOICE', count: 60, inputMode: 'MANUAL', voids: [] },
      { label: 'FCC 120Q TEXT', board: 'FCC', mode: 'SINGLE_CHOICE', count: 120, inputMode: 'TEXT', voids: [99] },
      { label: 'FCC 40Q TEXT', board: 'FCC', mode: 'SINGLE_CHOICE', count: 40, inputMode: 'TEXT', voids: [] },
      { label: 'FCC 70Q TEXT', board: 'FCC', mode: 'SINGLE_CHOICE', count: 70, inputMode: 'TEXT', voids: [15] },
      { label: 'Vunesp 100Q TEXT', board: 'VUNESP', mode: 'SINGLE_CHOICE', count: 100, inputMode: 'TEXT', voids: [22] },
      { label: 'Vunesp 80Q MANUAL', board: 'VUNESP', mode: 'SINGLE_CHOICE', count: 80, inputMode: 'MANUAL', voids: [] },
      { label: 'Vunesp 120Q TEXT', board: 'VUNESP', mode: 'SINGLE_CHOICE', count: 120, inputMode: 'TEXT', voids: [11] },
      { label: 'Vunesp 50Q TEXT', board: 'VUNESP', mode: 'SINGLE_CHOICE', count: 50, inputMode: 'TEXT', voids: [] },
      { label: 'Vunesp 60Q TEXT', board: 'VUNESP', mode: 'SINGLE_CHOICE', count: 60, inputMode: 'TEXT', voids: [4] },
    ];

    let passedUnder8s = 0;

    for (let i = 0; i < scenarios.length; i += 1) {
      const sc = scenarios[i]!;
      const storage = createMemoryStorage();
      const worker = makeSyntheticWorker({
        board: sc.board,
        mode: sc.mode,
        count: sc.count,
        voidQuestions: sc.voids,
        simulatedDelayMs: 5,
        ...(sc.customRule
          ? {
              coverRule: {
                correct: 2,
                wrong: 0,
                blank: 0,
                void_policy: 'AWARD_ALL',
                allow_negative: false,
                evidence: 'Cada questão valerá 2 pontos e não haverá desconto por erro.',
              },
            }
          : {}),
      });
      const svc = new ProcessingJobService(handle.db, {
        storage,
        worker,
        classifier: {
          providerName: 'noop-bg',
          modelName: 'noop',
          classifyBatch: vi.fn(async () => ({ provider: 'noop-bg', model: 'noop', items: [] })),
        },
        gapRecoveryProvider: null,
        keyRecoveryProvider: null,
        answersRecoveryProvider: null,
      });

      const rawAnswers = Array.from({ length: sc.count }, (_, idx) => {
        if ((idx + 1) % 10 === 0) return '-';
        if (sc.mode === 'TRUE_FALSE') return (idx + 1) % 2 === 1 ? 'C' : 'E';
        return ['A', 'B', 'C', 'D', 'E'][idx % 5]!;
      }).join('');

      // Usa usuario dedicado por lote para nao bater na cota de 15 jobs/hora do usuario unico
      const [benchUser] = await handle.db
        .insert(users)
        .values({ name: `Bench ${i}`, email: `bench-${i}@test.local`, role: 'USER' })
        .returning();

      const tStart = performance.now();
      const created = await svc.createJob(benchUser!.id, {
        answerInputMode: sc.inputMode,
        boardHint: sc.board,
        examFile: { fileName: `exam-${i}.pdf`, mimeType: 'application/pdf', sizeBytes: 120 },
        answerKeyFile: { fileName: `key-${i}.pdf`, mimeType: 'application/pdf', sizeBytes: 60 },
        ...(sc.inputMode === 'OMR'
          ? { answerSheetFile: { fileName: `sheet-${i}.jpg`, mimeType: 'image/jpeg', sizeBytes: 80 } }
          : {}),
        ...(sc.inputMode === 'TEXT' ? { rawAnswersText: rawAnswers } : {}),
      });

      await storage.putObject({
        key: created.job.storageKeysJson.examPdfKey!,
        body: Buffer.from(`%PDF-1.4-bench-exam-${i}-${sc.label}`),
        contentType: 'application/pdf',
      });
      await storage.putObject({
        key: created.job.storageKeysJson.answerKeyPdfKey!,
        body: Buffer.from(`%PDF-1.4-bench-key-${i}`),
        contentType: 'application/pdf',
      });
      if (sc.inputMode === 'OMR') {
        await storage.putObject({
          key: created.job.storageKeysJson.answerSheetKey!,
          body: Buffer.from(`fake-omr-${i}`),
          contentType: 'image/jpeg',
        });
      }

      // No modo MANUAL, envia o cartao antecipadamente ANTES de terminar a leitura (Decisoes 2, 5, 6)
      if (sc.inputMode === 'MANUAL') {
        const earlyRes = await svc.updateAnswers(benchUser!.id, created.job.id, {
          mode: 'MANUAL',
          answers: Array.from({ length: sc.count }, (_, idx) => {
            const n = idx + 1;
            if (n % 10 === 0) return { n, status: 'BLANK' as const, value: null };
            const value =
              sc.mode === 'TRUE_FALSE'
                ? n % 2 === 1
                  ? 'TRUE'
                  : 'FALSE'
                : (['A', 'B', 'C', 'D', 'E'][idx % 5] ?? 'A');
            return { n, status: 'ANSWERED' as const, value };
          }),
        });
        expect(earlyRes.earlySaved).toBe(true);
      }

      const started = await svc.startJob(benchUser!.id, created.job.id, {
        fastScoreMode: true,
        deferClassification: true,
        parallelExtraction: true,
      });
      const elapsedMs = performance.now() - tStart;

      expect(started.status).toBe('READY_FOR_REVIEW');
      expect(started.progressJson.scorePreview?.isPartial).toBe(false);
      expect(started.progressJson.doubtItems?.filter((d) => d.requiresHumanReview)).toHaveLength(0);
      expect((started.progressJson.latency as { aiCallsInScorePath?: number } | undefined)?.aiCallsInScorePath ?? 0).toBe(0);

      // Verifica regra especifica da prova sobrescrevendo regra padrao da banca (Decisao 12)
      if (sc.customRule) {
        expect(started.progressJson.scoringRuleProvenance?.source).toBe('EXAM_INSTRUCTIONS');
        // 90% corretas (ou anuladas) * 2 pts cada
        const expectedCorrectAndVoid = Array.from({ length: sc.count }, (_, idx): number => {
          const n = idx + 1;
          if (sc.voids.includes(n)) return 2;
          if (n % 10 === 0) return 0;
          return 2;
        }).reduce((a, b) => a + b, 0);
        expect(started.progressJson.scorePreview?.netScore).toBe(expectedCorrectAndVoid);
      }

      if (elapsedMs <= 8000) {
        passedUnder8s += 1;
      }
    }

    expect(passedUnder8s / scenarios.length).toBeGreaterThanOrEqual(0.95);
  });

  it('reaproveita prova do catálogo e aplica gabarito customizado enviado pelo usuário (Decisões 8, 10, 13)', async () => {
    const storage = createMemoryStorage();
    const [baseExam] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'Catálogo INSS 2025',
        board: 'CEBRASPE',
        examYear: 2025,
        takenAt: '2025-06-01',
        evaluationMode: 'TRUE_FALSE',
      })
      .returning();

    const pdfBuf = Buffer.from('%PDF-1.4-catalog-override-test');
    const pdfSha = sha256Hex(pdfBuf);

    await persistExamSourceToQb(handle.db, {
      userId: userAId,
      examId: baseExam!.id,
      examTitle: 'Catálogo INSS 2025',
      board: 'CEBRASPE',
      examYear: 2025,
      examFileSha256: pdfSha,
      materials: [],
      questions: [
        { n: 1, statement: 'Item 1 salvo no catálogo.', officialStatus: 'FINAL', officialValue: 'TRUE' },
        { n: 2, statement: 'Item 2 salvo no catálogo.', officialStatus: 'FINAL', officialValue: 'TRUE' },
      ],
    });

    // Identificacao segura por SHA-256 e listagem no catalogo
    const catalogList = await listSelectableCatalogExams(handle.db, userBId, { query: 'Catálogo INSS' });
    expect(catalogList.some((c) => c.examId === baseExam!.id)).toBe(true);

    const idMatch = await identifyExamMatch(handle.db, userBId, { examSha256: pdfSha });
    expect(idMatch.matched).toBe(true);
    expect(idMatch.confidence).toBe('PROVEN');
    expect(idMatch.missingMaterials).toEqual(['ANSWERS']);

    // Usuario B seleciona a prova do catalogo MAS envia um gabarito proprio invertendo a Q2 para FALSE
    const customKeyWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(),
      extractKey: vi.fn(async () => ({
        ok: true,
        board: 'CEBRASPE',
        evaluation_mode: 'TRUE_FALSE',
        version_type: 'FINAL' as const,
        items: [
          { n: 1, status: 'FINAL', value: 'TRUE' },
          { n: 2, status: 'FINAL', value: 'FALSE' },
        ],
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(handle.db, { storage, worker: customKeyWorker });
    const created = await svc.createJob(userBId, {
      catalogExamId: baseExam!.id,
      answerInputMode: 'TEXT',
      rawAnswersText: 'CE', // Q1=C (TRUE), Q2=E (FALSE)
      answerKeyFile: { fileName: 'meu-gabarito.pdf', mimeType: 'application/pdf', sizeBytes: 40 },
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4-custom-key'),
      contentType: 'application/pdf',
    });

    const finished = await svc.startJob(userBId, created.job.id, { fastScoreMode: true });
    expect(finished.reusedExamSource).toBe(true);
    expect(customKeyWorker.extractExam).not.toHaveBeenCalled();
    expect(customKeyWorker.extractKey).toHaveBeenCalledTimes(1);
    // Com o gabarito customizado (Q1=TRUE, Q2=FALSE) e respostas CE, ambos acertam -> nota 2!
    expect(finished.progressJson.scorePreview?.netScore).toBe(2);
    expect(finished.progressJson.scorePreview?.correctCount).toBe(2);

    // Isolamento de conta: User A nao acessa job do User B
    expect(await svc.getJobForUser(userAId, created.job.id)).toBeNull();
  });

  it('mantém marcações duvidosas pendentes (nota parcial), bloqueia fechamento até conferência e mede os dois tempos (Decisões 14, 21, 22)', async () => {
    const storage = createMemoryStorage();
    const worker = makeSyntheticWorker({
      board: 'CEBRASPE',
      mode: 'TRUE_FALSE',
      count: 4,
      omrUnreadable: [2],
    });
    const svc = new ProcessingJobService(handle.db, {
      storage,
      worker,
      answersRecoveryProvider: null,
    });

    const created = await svc.createJob(userAId, {
      answerInputMode: 'OMR',
      boardHint: 'CEBRASPE',
      examFile: { fileName: 'omr-doubt.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
      answerKeyFile: { fileName: 'omr-doubt-key.pdf', mimeType: 'application/pdf', sizeBytes: 50 },
      answerSheetFile: { fileName: 'omr-doubt-sheet.jpg', mimeType: 'image/jpeg', sizeBytes: 80 },
    });
    await storage.putObject({ key: created.job.storageKeysJson.examPdfKey!, body: Buffer.from('%PDF-omr-doubt'), contentType: 'application/pdf' });
    await storage.putObject({ key: created.job.storageKeysJson.answerKeyPdfKey!, body: Buffer.from('%PDF-omr-doubt-k'), contentType: 'application/pdf' });
    await storage.putObject({ key: created.job.storageKeysJson.answerSheetKey!, body: Buffer.from('img-omr-doubt'), contentType: 'image/jpeg' });

    const partialJob = await svc.startJob(userAId, created.job.id, { fastScoreMode: true });
    expect(partialJob.progressJson.scorePreview?.isPartial).toBe(true);
    expect(partialJob.progressJson.scorePreview?.pendingCount).toBe(1);
    expect((partialJob.progressJson.latency as { timeToReviewPromptMs?: number } | undefined)?.timeToReviewPromptMs).toBeGreaterThanOrEqual(0);

    // Commit bloqueado antes da conferencia
    await expect(svc.commitJob(userAId, created.job.id)).rejects.toBeInstanceOf(CommitBlockedError);

    // Usuario confere a questao #2 como ERRADO (FALSE)
    const doubt = partialJob.progressJson.doubtItems?.find((d) => d.questionNumber === 2);
    expect(doubt).toBeDefined();

    const resolved = await svc.resolveHumanDoubts(userAId, created.job.id, {
      resolutions: [
        {
          doubtId: doubt!.id,
          questionNumber: 2,
          target: 'USER_ANSWER',
          status: 'ANSWERED',
          value: 'FALSE',
        },
      ],
    });
    expect(resolved.remainingDoubtsCount).toBe(0);
    expect(resolved.scorePreview.isPartial).toBe(false);
    expect(resolved.scorePreview.netScore).toBe(4);
    expect(resolved.timeFromReviewToFinalScoreMs).toBeGreaterThanOrEqual(1);

    // Dois commits simultaneos produzem uma UNICA nota persistida (idempotencia concorrente)
    const [c1, c2] = await Promise.all([
      svc.commitJob(userAId, created.job.id),
      svc.commitJob(userAId, created.job.id),
    ]);
    expect(c1.examId).toBe(c2.examId);
    expect(c1.alreadyCommitted !== c2.alreadyCommitted).toBe(true);
  });

  it('reutiliza somente análises verificadas no cache de IA (nunca UNVERIFIED) (Decisões 26 e 27)', async () => {
    const contentHash = computeContentHash('Cada questão correta vale 1,5 ponto sem desconto.');
    const contextHash = computeContextHash({ boardKey: 'BANCA_TESTE', evaluationMode: 'SINGLE_CHOICE' });

    await storeAiAnalysis(handle.db, {
      analysisType: 'SCORING_RULE',
      contentHash,
      contextHash,
      resultJson: { correct: 1.5, wrong: 0, blank: 0, void_policy: 'AWARD_TO_ALL', allow_negative: false },
      aiConfidence: 'HIGH',
      verificationStatus: 'UNVERIFIED',
      modelUsed: 'gemini-test',
    });

    // UNVERIFIED nao pode ser reutilizado automaticamente
    const miss = await lookupVerifiedAnalysis(handle.db, 'SCORING_RULE', contentHash, contextHash);
    expect(miss).toBeNull();

    // Apos verificacao (AUTO_VERIFIED), passa a ser reutilizado
    await storeAiAnalysis(handle.db, {
      analysisType: 'SCORING_RULE',
      contentHash,
      contextHash,
      resultJson: { correct: 1.5, wrong: 0, blank: 0, void_policy: 'AWARD_TO_ALL', allow_negative: false },
      aiConfidence: 'HIGH',
      verificationStatus: 'AUTO_VERIFIED',
      modelUsed: 'gemini-test',
    });

    const hit = await lookupVerifiedAnalysis(handle.db, 'SCORING_RULE', contentHash, contextHash);
    expect(hit).not.toBeNull();
    expect(hit?.resultJson.correct).toBe(1.5);
  });

  it('reserva cota atômica sob concorrência, protege em andamento e encerra prova dependente de IA ao esgotar cota diária (Decisões 4 e 29)', async () => {
    const usage = new UsageTelemetryService(handle.db);
    // Configura teto apertado de 5 requisicoes diarias (100% breaker) para testar concorrencia e protecao de 20% (1 req)
    await handle.db
      .insert(integrationLimitsConfig)
      .values({
        id: 'default',
        geminiDailyRequestLimit: 5,
        geminiDailyTokenLimit: 100_000,
        geminiCircuitBreakerPct: 100,
        geminiCircuitBreakerEnabled: true,
      })
      .onConflictDoUpdate({
        target: integrationLimitsConfig.id,
        set: {
          geminiDailyRequestLimit: 5,
          geminiDailyTokenLimit: 100_000,
          geminiCircuitBreakerPct: 100,
          geminiCircuitBreakerEnabled: true,
        },
      });

    // 8 tentativas simultaneas de novos jobs disputando limite 5 (com 1 reservada para em andamento -> max 4 novos)
    const burst = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        usage.reserveGeminiQuota({
          operation: `BURST_${idx}`,
          requestedRequests: 1,
          requestedTokens: 1000,
          isInFlightJob: false,
        }),
      ),
    );
    const granted = burst.filter((r) => r.allowed);
    const blockedInFlight = burst.filter((r) => r.errorCode === 'AI_INFLIGHT_RESERVED');
    expect(granted).toHaveLength(4);
    expect(blockedInFlight.length).toBeGreaterThanOrEqual(1);

    // Job ja em andamento consegue usar a ultima vaga protegida (5a de 5)!
    const inFlightGrant = await usage.reserveGeminiQuota({
      operation: 'IN_FLIGHT_FINISH',
      requestedRequests: 1,
      requestedTokens: 1000,
      isInFlightJob: true,
    });
    expect(inFlightGrant.allowed).toBe(true);

    // Agora a cota diaria (5/5) esta esgotada -> prova com banca desconhecida que exige IA encerra com orientacao para o proximo dia
    const storage = createMemoryStorage();
    const unknownBoardWorker: ExtractorWorkerClient = {
      extractExam: async () => ({
        ok: true,
        board: 'BANCA_DESCONHECIDA_XYZ',
        evaluation_mode: 'SINGLE_CHOICE',
        metadata: { banca: 'BANCA_DESCONHECIDA_XYZ', titulo: 'Prova Banca Nova' },
        diagnostics: { text_sample: 'Instruções especiais da Banca Desconhecida XYZ para pontuação.' },
        questions: [
          {
            n: 1,
            t: 'SINGLE_CHOICE',
            s: 'Questão 1 banca desconhecida.',
            a: [['A', 'Op A'], ['B', 'Op B']],
            p: [1],
            m: [],
          },
        ],
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        warnings: [],
      }),
      extractKey: async () => ({
        ok: true,
        version_type: 'FINAL',
        items: [{ n: 1, status: 'FINAL', value: 'A' }],
        void_numbers: [],
        warnings: [],
      }),
      extractOmr: vi.fn(),
    };

    const svcNeedsAi = new ProcessingJobService(handle.db, {
      storage,
      worker: unknownBoardWorker,
      aiScoringRuleProvider: {
        inferRule: vi.fn(async () => null),
      },
    });
    const [uQuota] = await handle.db
      .insert(users)
      .values({ name: 'Quota User', email: 'quota-exhausted@test.local', role: 'USER' })
      .returning();

    const jExhaust = await svcNeedsAi.createJob(uQuota!.id, {
      answerInputMode: 'TEXT',
      rawAnswersText: 'A',
      examFile: { fileName: 'banca-nova.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
      answerKeyFile: { fileName: 'banca-nova-key.pdf', mimeType: 'application/pdf', sizeBytes: 40 },
    });
    await storage.putObject({ key: jExhaust.job.storageKeysJson.examPdfKey!, body: Buffer.from('%PDF-banca-nova'), contentType: 'application/pdf' });
    await storage.putObject({ key: jExhaust.job.storageKeysJson.answerKeyPdfKey!, body: Buffer.from('%PDF-banca-nova-k'), contentType: 'application/pdf' });

    await expect(
      svcNeedsAi.startJob(uQuota!.id, jExhaust.job.id, { fastScoreMode: true }),
    ).rejects.toBeInstanceOf(AiQuotaExhaustedError);

    const failedJob = await svcNeedsAi.getJobForUser(uQuota!.id, jExhaust.job.id);
    expect(failedJob?.status).toBe('FAILED');
    expect(failedJob?.progressJson.errorCode).toBe('AI_DAILY_QUOTA_EXHAUSTED');
    expect(failedJob?.errorLog).toContain('próximo dia');

    // Enquanto isso, uma prova legivel da FGV (regra ja salva no banco) CONTINUA funcionando sem IA mesmo com cota esgotada!
    const svcNoAi = new ProcessingJobService(handle.db, {
      storage,
      worker: makeSyntheticWorker({ board: 'FGV', mode: 'SINGLE_CHOICE', count: 10 }),
    });
    const jClean = await svcNoAi.createJob(uQuota!.id, {
      answerInputMode: 'TEXT',
      boardHint: 'FGV',
      rawAnswersText: 'ABCDEABCDE',
      examFile: { fileName: 'fgv-clean.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
      answerKeyFile: { fileName: 'fgv-clean-key.pdf', mimeType: 'application/pdf', sizeBytes: 40 },
    });
    await storage.putObject({ key: jClean.job.storageKeysJson.examPdfKey!, body: Buffer.from('%PDF-fgv-clean'), contentType: 'application/pdf' });
    await storage.putObject({ key: jClean.job.storageKeysJson.answerKeyPdfKey!, body: Buffer.from('%PDF-fgv-clean-k'), contentType: 'application/pdf' });

    const cleanDone = await svcNoAi.startJob(uQuota!.id, jClean.job.id, { fastScoreMode: true });
    expect(cleanDone.status).toBe('READY_FOR_REVIEW');
    expect(cleanDone.progressJson.scorePreview?.isPartial).toBe(false);
    expect(cleanDone.progressJson.scorePreview?.netScore).toBe(10);

    // Limpa reservas para nao afetar outros testes
    await handle.db.delete(aiQuotaReservations).where(eq(aiQuotaReservations.provider, 'GEMINI'));
  });
});
