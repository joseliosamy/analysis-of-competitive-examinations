import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockTaxonomyClassifier } from '@/modules/processing/classifier/mock-classifier';
import { ProcessingJobService } from '@/modules/processing/service';
import {
  createExtractorWorkerClient,
  type ExtractorWorkerClient,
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

describe('Google Cloud Vision OCR — Polling, Telemetria e Circuit Breaker (Vitest + PGlite)', () => {
  let dbCtx: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const userId = '00000000-0000-4000-8000-000000000092';

  beforeAll(async () => {
    dbCtx = await createIsolatedTestDatabase();
    await dbCtx.db.insert(users).values({
      id: userId,
      email: 'ocr-polling@example.com',
      name: 'OCR Polling Test',
      emailVerified: true,
      role: 'USER',
    });
    await seedCanonicalTaxonomy(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('faz polling em GET /tasks/{task_id} com 202 Accepted e envia allow_ocr=false quando solicitado', async () => {
    const taskId = 'task-ocr-123';
    const seenUrls: string[] = [];
    const sequence = [
      {
        ok: true,
        task_id: taskId,
        status: 'RUNNING_OCR',
        page: 5,
        total_pages: 10,
        ocr_applied: true,
        message: 'Aplicando OCR (página 5 de 10)...',
      },
      {
        ok: true,
        task_id: taskId,
        status: 'COMPLETED',
        page: 10,
        total_pages: 10,
        ocr_applied: true,
        message: 'Extração concluída.',
        result: {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          ocr_provider: 'google_vision',
          ocr_pages_used: 10,
          questions: [{ n: 1, t: 'TRUE_FALSE', s: 'Item extraído via Vision OCR.', p: [1], m: [] }],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: ['OCR via Google Cloud Vision aplicado.'],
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
      expect(result.ocr_pages_used).toBe(10);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ status: 'RUNNING_OCR', page: 5, totalPages: 10 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('registra ocr_pages_used na telemetria (GOOGLE_VISION / OCR_PAGES) e reflete no dashboard', async () => {
    const storage = createMemoryStorage();
    const mockWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        expect(options?.allowOcr).toBe(true);
        return {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          ocr_provider: 'google_vision',
          ocr_pages_used: 12,
          questions: [
            { n: 1, t: 'TRUE_FALSE', s: 'Questão lida via Google Cloud Vision.', p: [1], m: [] },
          ],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: ['OCR via Google Cloud Vision aplicado.'],
        };
      }),
      extractKey: vi.fn(async (_bytes, _name, options) => {
        expect(options?.allowOcr).toBe(true);
        return {
          ok: true,
          version_type: 'FINAL' as const,
          ocr_applied: true,
          ocr_provider: 'google_vision',
          ocr_pages_used: 2,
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
      body: Buffer.from('%PDF-1.4 scanned-exam-vision'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 scanned-key-vision'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');

    const usageSvc = new UsageTelemetryService(dbCtx.db);
    const summary = await usageSvc.getDashboardSummary(30);
    expect(summary.vision.pagesThisMonth).toBe(14);
    expect(summary.vision.monthlyLimit).toBe(1000);
    expect(summary.vision.pagesPct).toBeCloseTo(1.4, 1);
  });

  it('envia allowOcr=false quando o circuit breaker mensal do Vision (90%) é atingido', async () => {
    const usageSvc = new UsageTelemetryService(dbCtx.db);
    // Soma +900 páginas no mês atual (total >= 914 >= 90% de 1000)
    await usageSvc.recordEvent({
      provider: 'GOOGLE_VISION',
      operation: 'OCR_PAGES',
      status: 'SUCCESS',
      requestsCount: 900,
    });

    const quota = await usageSvc.checkVisionQuota();
    expect(quota.allowed).toBe(false);
    expect(quota.pagesThisMonth).toBeGreaterThanOrEqual(900);

    const storage = createMemoryStorage();
    let receivedAllowOcr: boolean | undefined;
    const mockWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        receivedAllowOcr = options?.allowOcr;
        throw new Error(
          'Worker Python respondeu 429 em /extract/exam: Limite mensal de OCR em nuvem atingido pela trava de segurança.',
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
      body: Buffer.from('%PDF-1.4 blocked-by-vision-cb'),
      contentType: 'application/pdf',
    });

    await expect(svc.startJob(userId, created.job.id)).rejects.toThrow('trava de segurança');
    expect(receivedAllowOcr).toBe(false);

    const blockedRows = await dbCtx.db
      .select()
      .from(integrationUsageEvents)
      .where(eq(integrationUsageEvents.status, 'BLOCKED_BY_LIMIT'));
    expect(blockedRows.some((r) => r.provider === 'GOOGLE_VISION')).toBe(true);
  });
});
