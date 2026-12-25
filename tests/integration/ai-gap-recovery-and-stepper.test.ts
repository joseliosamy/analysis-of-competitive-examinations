import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import type { TaxonomyClassifier } from '@/modules/processing/classifier/types';
import type { GapRecoveryProvider } from '@/modules/processing/gap-recovery';
import { ProcessingJobService } from '@/modules/processing/service';
import {
  type ExtractorWorkerClient,
  WorkerExtractionError,
} from '@/modules/processing/worker-client';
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

function make48of50Fixtures() {
  const questions48 = Array.from({ length: 50 }, (_, idx) => idx + 1)
    .filter((n) => n !== 19 && n !== 20)
    .map((n) => ({
      n,
      t: 'SINGLE_CHOICE',
      s: `Questão ${n} extraída pelo Python.`,
      a: [
        ['A', 'Opção A'],
        ['B', 'Opção B'],
        ['C', 'Opção C'],
        ['D', 'Opção D'],
        ['E', 'Opção E'],
      ] as Array<[string, string | null]>,
      p: [1],
      m: [],
    }));
  const key50 = Array.from({ length: 50 }, (_, idx) => ({
    n: idx + 1,
    status: 'VALID',
    value: ['A', 'B', 'C', 'D', 'E'][idx % 5]!,
  }));
  const gapWindows = [
    {
      missing_numbers: [19, 20],
      text_window: '19 Enunciado recuperado da 19... (A) A19 ... 20 Enunciado recuperado da 20...',
    },
  ];
  return { questions48, key50, gapWindows };
}

describe('AI Gap Recovery + Stepper em Cascata (Vitest + PGlite)', () => {
  let dbCtx: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const userId = '00000000-0000-4000-8000-000000000097';

  beforeAll(async () => {
    dbCtx = await createIsolatedTestDatabase();
    await dbCtx.db.insert(users).values({
      id: userId,
      email: 'gap-recovery@example.com',
      name: 'Gap Recovery Test',
      emailVerified: true,
      role: 'USER',
    });
    await seedCanonicalTaxonomy(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('recupera 2 lacunas (48 -> 50/50), grava GAP_RECOVERY na telemetria e avança para classificação com substeps', async () => {
    const storage = createMemoryStorage();
    const { questions48, key50, gapWindows } = make48of50Fixtures();

    const worker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        expected_questions_from_cover: 50,
        gap_windows: gapWindows,
        questions: questions48,
        materials: [],
        missing_numbers: [19, 20],
        duplicated_numbers: [],
        warnings: [],
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        version_type: 'FINAL' as const,
        items: key50,
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const gapProvider: GapRecoveryProvider = {
      recoverGapBatch: vi.fn(async () => ({
        questions: [
          {
            n: 19,
            questionType: 'SINGLE_CHOICE' as const,
            statement: 'Enunciado recuperado da 19 com IA.',
            alternatives: [
              ['A', 'A19'],
              ['B', 'B19'],
              ['C', 'C19'],
              ['D', 'D19'],
              ['E', 'E19'],
            ] as Array<[string, string | null]>,
            sharedMaterialHint: null,
            recoveredByAi: true as const,
          },
          {
            n: 20,
            questionType: 'SINGLE_CHOICE' as const,
            statement: 'Enunciado recuperado da 20 com IA.',
            alternatives: [
              ['A', 'A20'],
              ['B', 'B20'],
              ['C', 'C20'],
              ['D', 'D20'],
              ['E', 'E20'],
            ] as Array<[string, string | null]>,
            sharedMaterialHint: null,
            recoveredByAi: true as const,
          },
        ],
        inputTokens: 450,
        outputTokens: 210,
        model: 'gemini-3.5-flash-lite',
        warnings: [],
      })),
    };

    const classifySpy = vi.fn(async (input: { questions: Array<{ n: number }> }) => ({
      provider: 'mock-cls',
      model: 'test-model',
      items: input.questions.map((q) => ({
        n: q.n,
        matched_node_id: null,
        suggested_subject: 'Geografia',
        suggested_path: ['Demografia'],
        confidence: 'HIGH' as const,
      })),
    }));
    const classifier: TaxonomyClassifier = {
      providerName: 'mock-cls',
      modelName: 'test-model',
      classifyBatch: classifySpy,
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker,
      classifier,
      gapRecoveryProvider: gapProvider,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ibge_48_50.pdf', mimeType: 'application/pdf', sizeBytes: 256 },
      answerKeyFile: { fileName: 'gab_50.pdf', mimeType: 'application/pdf', sizeBytes: 64 },
      answerKeyVersionType: 'FINAL',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-48-50-ok'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 gab-50-ok'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');
    expect(gapProvider.recoverGapBatch).toHaveBeenCalledTimes(1);
    expect(classifySpy).toHaveBeenCalled();

    const draft = compactV2ImportSchema.parse(done.draftPayloadJson);
    expect(draft.questions).toHaveLength(50);
    expect(draft.questions.find((q) => q.n === 19)?.s).toContain('recuperado da 19');
    expect(draft.questions.find((q) => q.n === 20)?.s).toContain('recuperado da 20');

    // Telemetria GAP_RECOVERY gravada
    const events = await dbCtx.db
      .select()
      .from(integrationUsageEvents)
      .where(eq(integrationUsageEvents.operation, 'GAP_RECOVERY'));
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0]?.provider).toBe('GEMINI');

    // Stepper em cascata populado em progressJson.steps
    const steps = done.progressJson?.steps;
    expect(steps?.EXTRACT_EXAM?.status).toBe('COMPLETED');
    expect(steps?.EXTRACT_EXAM?.summary).toContain('2 recuperadas com IA');
    expect(steps?.EXTRACT_EXAM?.substeps.some((s) => s.label.includes('Recuperando 2 questões'))).toBe(true);
    expect(steps?.EXTRACT_KEY?.status).toBe('COMPLETED');
    expect(steps?.EXTRACT_ANSWERS?.status).toBe('COMPLETED');
    expect(steps?.CLASSIFY?.status).toBe('COMPLETED');
  });

  it('aborta em INCOMPLETE_EXTRACTION sem classificar se resgate recuperar apenas 1 de 2 lacunas', async () => {
    const storage = createMemoryStorage();
    const { questions48, key50, gapWindows } = make48of50Fixtures();

    const worker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        expected_questions_from_cover: 50,
        gap_windows: gapWindows,
        questions: questions48,
        materials: [],
        missing_numbers: [19, 20],
        duplicated_numbers: [],
        warnings: [],
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        version_type: 'FINAL' as const,
        items: key50,
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const partialGapProvider: GapRecoveryProvider = {
      recoverGapBatch: vi.fn(async () => ({
        questions: [
          {
            n: 19,
            questionType: 'SINGLE_CHOICE' as const,
            statement: 'Apenas a 19 foi recuperada.',
            alternatives: [['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']] as Array<
              [string, string | null]
            >,
            sharedMaterialHint: null,
            recoveredByAi: true as const,
          },
        ],
        inputTokens: 300,
        outputTokens: 120,
        model: 'gemini-3.5-flash-lite',
        warnings: ['Questão 20 não localizada no trecho.'],
      })),
    };

    const classifySpy = vi.fn();
    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker,
      classifier: {
        providerName: 'mock-cls-blocked',
        modelName: 'test-model',
        classifyBatch: classifySpy,
      },
      gapRecoveryProvider: partialGapProvider,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ibge_partial.pdf', mimeType: 'application/pdf', sizeBytes: 256 },
      answerKeyFile: { fileName: 'gab_50_p.pdf', mimeType: 'application/pdf', sizeBytes: 64 },
      answerKeyVersionType: 'FINAL',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-partial-1-2'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 gab-50-partial'),
      contentType: 'application/pdf',
    });

    let err: unknown;
    try {
      await svc.startJob(userId, created.job.id);
    } catch (caught) {
      err = caught;
    }

    expect(err).toBeInstanceOf(WorkerExtractionError);
    const diag = (err as WorkerExtractionError).diagnostics;
    expect(diag?.stage).toBe('INCOMPLETE_EXTRACTION');
    expect(diag?.extracted_count).toBe(49);
    expect(diag?.recovered_by_ai_count).toBe(1);
    expect(diag?.missing_question_numbers).toEqual([20]);
    expect(diag?.gap_recovery_debug?.windows_sent).toBe(1);
    expect(diag?.gap_recovery_debug?.window_details[0]).toMatchObject({
      missing_numbers: [19, 20],
      recovered_numbers: [19],
    });
    expect(diag?.gap_recovery_debug?.window_details[0]?.text_window_chars).toBeGreaterThan(10);
    expect(classifySpy).not.toHaveBeenCalled();

    const saved = await svc.getJobForUser(userId, created.job.id);
    expect(saved?.progressJson?.steps?.EXTRACT_EXAM?.status).toBe('FAILED');
  });

  it('preserva histórico de substeps durante o polling de OCR no caderno e no gabarito', async () => {
    const storage = createMemoryStorage();
    let midKeySubstepsCount = 0;

    const worker: ExtractorWorkerClient = {
      extractExam: vi.fn(async (_bytes, _name, options) => {
        if (options?.onProgress) {
          await options.onProgress({
            status: 'RUNNING_OCR',
            page: 1,
            totalPages: 2,
            message: 'Aplicando OCR (página 1 de 2)...',
          });
          await options.onProgress({
            status: 'RUNNING_OCR',
            page: 2,
            totalPages: 2,
            message: 'Aplicando OCR (página 2 de 2)...',
          });
        }
        return {
          ok: true,
          board: 'CEBRASPE',
          evaluation_mode: 'TRUE_FALSE',
          ocr_applied: true,
          questions: [{ n: 1, t: 'TRUE_FALSE', s: 'Item 1 OCR', p: [1], m: [] }],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          warnings: [],
        };
      }),
      extractKey: vi.fn(async (_bytes, _name, options) => {
        if (options?.onProgress) {
          await options.onProgress({
            status: 'RUNNING_OCR',
            page: 1,
            totalPages: 1,
            message: 'Aplicando OCR no gabarito (página 1 de 1)...',
          });
          const snap = await svc.getJobForUser(userId, created.job.id);
          // Verifica que EXTRACT_EXAM nao foi apagado ao atualizar EXTRACT_KEY!
          expect(snap?.progressJson?.steps?.EXTRACT_EXAM?.status).toBe('COMPLETED');
          midKeySubstepsCount = snap?.progressJson?.steps?.EXTRACT_KEY?.substeps?.length ?? 0;
        }
        return {
          ok: true,
          version_type: 'FINAL' as const,
          items: [{ n: 1, status: 'FINAL', value: 'TRUE' }],
          void_numbers: [],
          warnings: [],
        };
      }),
      extractOmr: vi.fn(),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker,
      classifier: {
        providerName: 'mock-cls-sub',
        modelName: 'test-model',
        classifyBatch: async () => ({
          provider: 'mock-cls-sub',
          model: 'test-model',
          items: [
            {
              n: 1,
              matched_node_id: null,
              suggested_subject: 'Língua Portuguesa',
              suggested_path: ['Interpretação'],
              confidence: 'HIGH',
            },
          ],
        }),
      },
      gapRecoveryProvider: null,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ocr_substeps.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
      answerKeyFile: { fileName: 'gab_substeps.pdf', mimeType: 'application/pdf', sizeBytes: 50 },
      answerKeyVersionType: 'FINAL',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ocr-sub-exam'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 ocr-sub-key'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');
    expect(midKeySubstepsCount).toBeGreaterThanOrEqual(2);
    const examSubs = done.progressJson?.steps?.EXTRACT_EXAM?.substeps ?? [];
    // Atualiza a linha de OCR in-place para nao duplicar paginas no menu em cascata
    expect(examSubs.filter((s) => s.label.startsWith('Aplicando leitura OCR'))).toHaveLength(1);
    expect(examSubs.some((s) => s.label.includes('2 de 2'))).toBe(true);
    const keySubs = done.progressJson?.steps?.EXTRACT_KEY?.substeps ?? [];
    expect(keySubs.some((s) => s.label.includes('Aplicando OCR no gabarito'))).toBe(true);
  });
});
