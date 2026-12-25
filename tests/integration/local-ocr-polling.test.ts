import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockTaxonomyClassifier } from '@/modules/processing/classifier/mock-classifier';
import { ProcessingJobService } from '@/modules/processing/service';
import {
  createExtractorWorkerClient,
  type ExtractorWorkerClient,
  WorkerExtractionError,
  type WorkerOcrProgress,
} from '@/modules/processing/worker-client';
import { UsageTelemetryService } from '@/modules/usage/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { integrationUsageEvents, users } from '@/server/db/schema';
import { seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';
import type { StorageProvider } from '@/server/storage/types';

function createMemoryStorage() {
  const store = new Map<string, Buffer>();
  const storage: StorageProvider = {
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
    getObject: async (key) => store.get(key)!,
    deleteObject: async (key) => {
      store.delete(key);
    },
    exists: async (key) => store.has(key),
  };
  return storage;
}

describe('OCR.space API — Polling, Telemetria e Circuit Breaker Diário/Mensal (Vitest + PGlite)', () => {
  let dbCtx: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const userId = '00000000-0000-4000-8000-000000000092';

  beforeAll(async () => {
    dbCtx = await createIsolatedTestDatabase();
    await dbCtx.db.insert(users).values({
      id: userId,
      email: 'ocr-space@example.com',
      name: 'OCR.space Test',
      emailVerified: true,
      role: 'USER',
    });
    await seedCanonicalTaxonomy(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('faz polling em GET /tasks/{task_id} com 202 Accepted e envia allow_ocr=false quando solicitado', async () => {
    const taskId = 'task-ocr-space-123';
    const seenUrls: string[] = [];
    const sequence = [
      {
        ok: true,
        task_id: taskId,
        status: 'RUNNING_OCR',
        page: 3,
        total_pages: 8,
        ocr_applied: true,
        message: 'Aplicando OCR (página 3 de 8)...',
      },
      {
        ok: true,
        task_id: taskId,
        status: 'COMPLETED',
        page: 8,
        total_pages: 8,
        ocr_applied: true,
        message: 'Extração concluída.',
        result: {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          ocr_provider: 'ocr_space',
          ocr_pages_used: 8,
          ocr_requests_used: 3,
          questions: [{ n: 1, t: 'TRUE_FALSE', s: 'Item extraído via OCR.space.', p: [1], m: [] }],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: ['OCR.space aplicado.'],
        },
      },
    ];

    let pollIdx = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes('/extract/exam')) {
        return new Response(JSON.stringify({ ok: true, task_id: taskId, status: 'QUEUED' }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes(`/tasks/${taskId}`)) {
        const next = sequence[pollIdx] ?? sequence[sequence.length - 1]!;
        pollIdx += 1;
        return new Response(JSON.stringify(next), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    try {
      const client = createExtractorWorkerClient(
        { EXTRACTOR_WORKER_URL: 'http://worker.local' },
        { pollIntervalMs: 0, maxPollAttempts: 10 },
      );

      const seen: WorkerOcrProgress[] = [];
      const result = await client.extractExam(Buffer.from('%PDF-1.4 scan'), 'scan.pdf', {
        asyncMode: true,
        allowOcr: false,
        onProgress: (p) => {
          seen.push(p);
        },
      });

      expect(seenUrls[0]).toContain('allow_ocr=false');
      expect(result.ocr_applied).toBe(true);
      expect(result.ocr_provider).toBe('ocr_space');
      expect(result.ocr_requests_used).toBe(3);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ status: 'RUNNING_OCR', page: 3, totalPages: 8 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('registra ocr_requests_used na telemetria (OCR_SPACE / OCR_REQUESTS) e reflete no dashboard', async () => {
    const storage = createMemoryStorage();
    const mockWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        expect(options?.allowOcr).toBe(true);
        return {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          ocr_provider: 'ocr_space',
          ocr_pages_used: 8,
          ocr_requests_used: 3,
          questions: [
            { n: 1, t: 'TRUE_FALSE', s: 'Questão lida via OCR.space.', p: [1], m: [] },
          ],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: ['OCR.space aplicado.'],
        };
      }),
      extractKey: vi.fn(async (_bytes, _name, options) => {
        expect(options?.allowOcr).toBe(true);
        return {
          ok: true,
          version_type: 'FINAL' as const,
          ocr_applied: true,
          ocr_provider: 'ocr_space',
          ocr_pages_used: 2,
          ocr_requests_used: 1,
          items: [{ n: 1, status: 'FINAL', value: 'TRUE' }],
          void_numbers: [],
          warnings: [],
        };
      }),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: mockWorker,
      classifier: new MockTaxonomyClassifier(),
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'prova_escaneada.pdf', mimeType: 'application/pdf', sizeBytes: 256 },
      answerKeyFile: { fileName: 'gab_escaneado.pdf', mimeType: 'application/pdf', sizeBytes: 128 },
      answerKeyVersionType: 'FINAL',
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 scanned-exam-ocr-space'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 scanned-key-ocr-space'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');

    const usageSvc = new UsageTelemetryService(dbCtx.db);
    const summary = await usageSvc.getDashboardSummary(30);
    expect(summary.ocrSpace.requestsToday).toBe(4);
    expect(summary.ocrSpace.requestsThisMonth).toBe(4);
    expect(summary.ocrSpace.dailyLimit).toBe(500);
    expect(summary.ocrSpace.monthlyLimit).toBe(25000);
  });

  it('envia allowOcr=false quando o circuit breaker diário do OCR.space (90%) é atingido', async () => {
    const usageSvc = new UsageTelemetryService(dbCtx.db);
    // Soma +450 reqs hoje (total = 454 >= 90% de 500)
    await usageSvc.recordEvent({
      provider: 'OCR_SPACE',
      operation: 'OCR_REQUESTS',
      status: 'SUCCESS',
      requestsCount: 450,
    });

    const quota = await usageSvc.checkOcrSpaceQuota();
    expect(quota.allowed).toBe(false);
    expect(quota.requestsToday).toBeGreaterThanOrEqual(450);

    const storage = createMemoryStorage();
    let receivedAllowOcr: boolean | undefined;
    const mockWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        receivedAllowOcr = options?.allowOcr;
        throw new Error(
          'Worker Python respondeu 429 em /extract/exam: Limite de requisições de OCR (OCR.space) atingido pela trava de segurança do plano gratuito.',
        );
      }),
      extractKey: vi.fn(),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: mockWorker,
      classifier: new MockTaxonomyClassifier(),
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'prova_bloqueada.pdf', mimeType: 'application/pdf', sizeBytes: 256 },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 blocked-by-ocr-space-cb'),
      contentType: 'application/pdf',
    });

    await expect(svc.startJob(userId, created.job.id)).rejects.toThrow('trava de segurança');
    expect(receivedAllowOcr).toBe(false);

    const blockedRows = await dbCtx.db
      .select()
      .from(integrationUsageEvents)
      .where(eq(integrationUsageEvents.status, 'BLOCKED_BY_LIMIT'));
    expect(blockedRows.some((r) => r.provider === 'OCR_SPACE')).toBe(true);
  });

  it('preserva diagnostics estruturado do worker (HTTP 422) no ProcessingJobService', async () => {
    const sampleDiagnostics = {
      stage: 'QUESTION_PARSING',
      ocr_applied: true,
      ocr_provider: 'ocr_space',
      ocr_fallback_used: 'parsed_text',
      pages_total: 12,
      chars_before_ocr: 0,
      chars_after_ocr: 18420,
      detected_board: 'GENERIC_MC',
      chunks_summary: '4 enviados, 4 OK',
      text_sample: 'IBGE 2010 — Prova Branca Recenseador...',
      reason:
        'OCR retornou 18420 caracteres, mas o extrator GENERIC_MC encontrou 0 questões compatíveis com o padrão esperado.',
    };

    // 1. Verifica parsing de diagnostics no WorkerClient a partir do corpo HTTP 422
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ detail: sampleDiagnostics.reason, diagnostics: sampleDiagnostics }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    let caught: unknown;
    try {
      const client = createExtractorWorkerClient({ EXTRACTOR_WORKER_URL: 'http://worker.local' });
      await client.extractExam(Buffer.from('%PDF-1.4 bad'), 'bad.pdf');
    } catch (err) {
      caught = err;
    } finally {
      vi.unstubAllGlobals();
    }
    expect(caught).toBeInstanceOf(WorkerExtractionError);
    expect((caught as WorkerExtractionError).diagnostics).toEqual(sampleDiagnostics);

    // 2. Verifica persistência no processing_jobs.progressJson.diagnostics
    const storage = createMemoryStorage();
    const diagWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => {
        throw new WorkerExtractionError(sampleDiagnostics.reason, {
          diagnostics: sampleDiagnostics,
          statusCode: 422,
        });
      }),
      extractKey: vi.fn(),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: diagWorker,
      classifier: new MockTaxonomyClassifier(),
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ibge_diag.pdf', mimeType: 'application/pdf', sizeBytes: 512 },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-diag-sample'),
      contentType: 'application/pdf',
    });

    let serviceErr: unknown;
    try {
      await svc.startJob(userId, created.job.id);
    } catch (err) {
      serviceErr = err;
    }
    expect(serviceErr).toBeInstanceOf(WorkerExtractionError);
    expect((serviceErr as WorkerExtractionError).diagnostics).toEqual(sampleDiagnostics);

    const saved = await svc.getJobForUser(userId, created.job.id);
    expect(saved?.status).toBe('FAILED');
    expect(saved?.progressJson?.diagnostics).toEqual(sampleDiagnostics);
  });
});
