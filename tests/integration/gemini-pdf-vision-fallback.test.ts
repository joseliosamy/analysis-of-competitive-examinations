import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import { MockTaxonomyClassifier } from '@/modules/processing/classifier/mock-classifier';
import type { PdfVisionFallbackExtractor } from '@/modules/processing/gemini-pdf-extractor';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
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

describe('Gemini PDF Vision Fallback (Integração PGlite)', () => {
  let dbCtx: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const userId = '00000000-0000-4000-8000-000000000091';

  beforeAll(async () => {
    dbCtx = await createIsolatedTestDatabase();
    await dbCtx.db.insert(users).values({
      id: userId,
      email: 'vision-fallback@example.com',
      name: 'Vision Test',
      emailVerified: true,
      role: 'USER',
    });
    await seedCanonicalTaxonomy(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('aciona fallback de visão do Gemini quando pdfplumber falha (PDF corrompido) e registra telemetria', async () => {
    const storage = createMemoryStorage();
    const failingWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => {
        throw new Error(
          'Worker Python respondeu 422 em /extract/exam: {"detail":"Não foi possível extrair texto legível deste PDF"}',
        );
      }),
      extractKey: vi.fn(async () => ({
        ok: true,
        version_type: 'FINAL' as const,
        items: [],
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const fallback: PdfVisionFallbackExtractor = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        questions: [
          {
            n: 1,
            t: 'SINGLE_CHOICE',
            s: 'Questão 1 extraída por visão do PDF IBGE.',
            a: [
              ['A', 'Alternativa A'],
              ['B', 'Alternativa B'],
              ['C', 'Alternativa C'],
              ['D', 'Alternativa D'],
            ] as Array<[string, string | null]>,
            p: [2],
            m: [],
          },
          {
            n: 2,
            t: 'SINGLE_CHOICE',
            s: 'Questão 2 extraída por visão do PDF IBGE.',
            a: [
              ['A', 'Alternativa A'],
              ['B', 'Alternativa B'],
              ['C', 'Alternativa C'],
              ['D', 'Alternativa D'],
            ] as Array<[string, string | null]>,
            p: [2],
            m: [],
          },
        ],
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        review_required: [1, 2],
        warnings: [
          'O PDF do caderno não possuía texto selecionável legível; a extração foi realizada automaticamente via Gemini (visão de imagem).',
        ],
        inputTokens: 1200,
        outputTokens: 350,
        model: 'gemini-3.5-flash-lite',
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE' as const,
        version_type: 'FINAL' as const,
        items: [
          { n: 1, status: 'VALID', value: 'B' },
          { n: 2, status: 'VALID', value: 'D' },
        ],
        void_numbers: [],
        warnings: [
          'O PDF do gabarito não possuía texto selecionável legível; a leitura foi realizada automaticamente via Gemini (visão de imagem).',
        ],
        inputTokens: 300,
        outputTokens: 80,
        model: 'gemini-3.5-flash-lite',
      })),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: failingWorker,
      classifier: new MockTaxonomyClassifier(),
      pdfVisionFallback: fallback,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: {
        fileName: 'prova_branca_gabarito1.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 128,
      },
      answerKeyFile: {
        fileName: 'gabaritos_ibge.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 64,
      },
      answerKeyVersionType: 'FINAL',
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 obfuscated-exam'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 obfuscated-key'),
      contentType: 'application/pdf',
    });

    const finished = await svc.startJob(userId, created.job.id);
    expect(finished.status).toBe('READY_FOR_REVIEW');
    expect(fallback.extractExam).toHaveBeenCalledTimes(1);
    expect(fallback.extractKey).toHaveBeenCalledTimes(1);

    const draft = compactV2ImportSchema.parse(finished.draftPayloadJson);
    expect(draft.exam.board).toBe('CESGRANRIO');
    expect(draft.exam.evaluation_mode).toBe('SINGLE_CHOICE');
    expect(draft.questions).toHaveLength(2);
    expect(draft.questions[0]?.g).toEqual({ status: 'VALID', value: 'B' });
    expect(draft.questions[1]?.g).toEqual({ status: 'VALID', value: 'D' });

    const warnings = (finished.warningsJson ?? []) as string[];
    expect(warnings.some((w) => w.includes('Gemini'))).toBe(true);

    const usageEvents = await dbCtx.db
      .select()
      .from(integrationUsageEvents)
      .where(eq(integrationUsageEvents.provider, 'GEMINI'));
    const ops = usageEvents.map((e) => e.operation);
    expect(ops).toContain('EXTRACT_EXAM_FALLBACK');
    expect(ops).toContain('EXTRACT_KEY_FALLBACK');
  });

  it('NÃO chama fallback do Gemini quando pdfplumber extrai normalmente', async () => {
    const storage = createMemoryStorage();
    const okWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'FGV',
        evaluation_mode: 'SINGLE_CHOICE',
        questions: [
          {
            n: 1,
            t: 'SINGLE_CHOICE',
            s: 'Questão legível normalmente.',
            a: [
              ['A', 'Opção A'],
              ['B', 'Opção B'],
            ] as Array<[string, string | null]>,
            p: [1],
            m: [],
          },
        ],
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        review_required: [],
        warnings: [],
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        version_type: 'FINAL' as const,
        items: [{ n: 1, status: 'VALID', value: 'A' }],
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const fallback: PdfVisionFallbackExtractor = {
      extractExam: vi.fn(),
      extractKey: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: okWorker,
      classifier: new MockTaxonomyClassifier(),
      pdfVisionFallback: fallback,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: {
        fileName: 'fgv_legivel.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 128,
      },
      answerKeyFile: {
        fileName: 'fgv_gab.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 64,
      },
      answerKeyVersionType: 'FINAL',
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 legible-exam'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 legible-key'),
      contentType: 'application/pdf',
    });

    const finished = await svc.startJob(userId, created.job.id);
    expect(finished.status).toBe('READY_FOR_REVIEW');
    expect(fallback.extractExam).not.toHaveBeenCalled();
    expect(fallback.extractKey).not.toHaveBeenCalled();
  });

  it('marca job como FAILED com mensagem amigável quando não há fallback configurado', async () => {
    const storage = createMemoryStorage();
    const failingWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => {
        throw new Error(
          'Worker Python respondeu 422 em /extract/exam: {"detail":"Não foi possível extrair texto legível deste PDF"}',
        );
      }),
      extractKey: vi.fn(),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: failingWorker,
      classifier: new MockTaxonomyClassifier(),
      pdfVisionFallback: null,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: {
        fileName: 'sem_texto.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 128,
      },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 no-text-no-fallback'),
      contentType: 'application/pdf',
    });

    await expect(svc.startJob(userId, created.job.id)).rejects.toThrow(
      'Não foi possível extrair texto legível deste PDF',
    );
    const reloaded = await svc.getJobForUser(userId, created.job.id);
    expect(reloaded?.status).toBe('FAILED');
  });
});
