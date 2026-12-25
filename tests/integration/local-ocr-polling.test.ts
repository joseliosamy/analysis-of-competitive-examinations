import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockTaxonomyClassifier } from '@/modules/processing/classifier/mock-classifier';
import { ProcessingJobService } from '@/modules/processing/service';
import {
  createExtractorWorkerClient,
  type ExtractorWorkerClient,
  type WorkerOcrProgress,
} from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import { users } from '@/server/db/schema';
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

describe('Local OCR Pipeline — Worker 202 Polling & Progress (Vitest)', () => {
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

  it('faz polling em GET /tasks/{task_id} quando worker responde 202 Accepted com RUNNING_OCR', async () => {
    const taskId = 'task-ocr-123';
    const sequence = [
      {
        ok: true,
        task_id: taskId,
        status: 'RUNNING_OCR',
        page: 1,
        total_pages: 3,
        ocr_applied: true,
        message: 'Aplicando OCR (página 1 de 3)...',
      },
      {
        ok: true,
        task_id: taskId,
        status: 'RUNNING_OCR',
        page: 2,
        total_pages: 3,
        ocr_applied: true,
        message: 'Aplicando OCR (página 2 de 3)...',
      },
      {
        ok: true,
        task_id: taskId,
        status: 'COMPLETED',
        page: 3,
        total_pages: 3,
        ocr_applied: true,
        message: 'Extração concluída.',
        result: {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          questions: [{ n: 1, t: 'TRUE_FALSE', s: 'Item extraído via OCR.', p: [1], m: [] }],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: ['OCR local aplicado; revise os textos.'],
        },
      },
    ];

    let pollIdx = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/extract/exam?async=true')) {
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
        onProgress: (p) => {
          seen.push(p);
        },
      });

      expect(result.ocr_applied).toBe(true);
      expect(result.questions).toHaveLength(1);
      expect(seen).toHaveLength(2);
      expect(seen[0]).toMatchObject({ status: 'RUNNING_OCR', page: 1, totalPages: 3 });
      expect(seen[1]).toMatchObject({ status: 'RUNNING_OCR', page: 2, totalPages: 3 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('atualiza progressJson e mantém aviso de OCR no ProcessingJobService', async () => {
    const storage = createMemoryStorage();
    const seenMessages: Array<string | null | undefined> = [];

    const mockWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        if (options?.onProgress) {
          await options.onProgress({
            status: 'RUNNING_OCR',
            page: 2,
            totalPages: 5,
            message: 'Aplicando OCR (página 2 de 5)...',
          });
          const snap = await svc.getJobForUser(userId, created.job.id);
          seenMessages.push(snap?.progressJson?.message);
        }
        return {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          questions: [
            {
              n: 1,
              t: 'TRUE_FALSE',
              s: 'Questão lida via OCR local.',
              p: [1],
              m: [],
            },
          ],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          review_required: [1],
          warnings: [
            'Este documento não possuía camada de texto selecionável legível e foi processado via OCR local.',
          ],
        };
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
      examFile: {
        fileName: 'prova_escaneada.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 256,
      },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 scanned'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');
    expect(seenMessages).toContain('Aplicando OCR (página 2 de 5)...');
    expect(done.warningsJson.some((w) => w.includes('OCR local'))).toBe(true);
  });
});
