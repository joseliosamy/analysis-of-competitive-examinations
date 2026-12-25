import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnswersRecoveryProvider } from '@/modules/processing/answers-recovery';
import type { TaxonomyClassifier } from '@/modules/processing/classifier/types';
import type { GapRecoveryProvider } from '@/modules/processing/gap-recovery';
import type { KeyRecoveryProvider } from '@/modules/processing/key-recovery';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import { integrationUsageEvents, users } from '@/server/db/schema';
import { seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';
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
    getObject: async (key) => store.get(key)!,
    exists: async (key) => store.has(key),
    deleteObject: async (key) => {
      store.delete(key);
    },
  };
}

describe('Fallback IA: Gabarito (KEY_RECOVERY), Folha (ANSWERS_RECOVERY), Q#19 e Ordem do Stepper', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    await seedCanonicalTaxonomy(handle.db);
    const [u] = await handle.db
      .insert(users)
      .values({
        name: 'Candidato Fallback IA',
        email: 'fallback-ia@example.com',
        emailVerified: true,
        role: 'USER',
      })
      .returning();
    userId = u!.id;
  }, 60_000);

  afterAll(async () => {
    await handle.close();
  });

  it('recupera gabarito (3/4->4/4), folha com OCR+IA, valida Q#3 sem opcoes (1 retry) e mantem ordem cronologica dos substeps', async () => {
    const storage = createMemoryStorage();
    let gapCalls = 0;

    const fakeWorker: ExtractorWorkerClient = {
      extractExam: async (_bytes, _name, opts) => {
        await opts?.onProgress?.({
          status: 'RUNNING_OCR',
          page: 1,
          totalPages: 2,
          message: 'OCR 1/2',
        });
        await opts?.onProgress?.({
          status: 'RUNNING_OCR',
          page: 2,
          totalPages: 2,
          message: 'OCR 2/2',
        });
        return {
          ok: true,
          board: 'CESGRANRIO',
          evaluation_mode: 'SINGLE_CHOICE',
          ocr_applied: true,
          ocr_provider: 'ocr_space',
          ocr_pages_used: 2,
          ocr_requests_used: 1,
          metadata: {
            orgao: 'IBGE',
            cargo: 'Recenseador',
            ano: 2010,
            caderno: 'Prova Branca',
            expected_questions_from_cover: 4,
          },
          expected_questions_from_cover: 4,
          gap_windows: [
            { missing_numbers: [3], pages: [2], text_window: '3 Enunciado completo da questao 3...' },
          ],
          questions: [1, 2, 4].map((n) => ({
            n,
            t: 'SINGLE_CHOICE',
            s: `Enunciado ${n}`,
            a: [
              ['A', 'Opção A'],
              ['B', 'Opção B'],
              ['C', 'Opção C'],
              ['D', 'Opção D'],
            ],
            p: [1],
            m: [],
          })),
          materials: [],
          missing_numbers: [3],
          duplicated_numbers: [],
          warnings: [],
        };
      },
      extractKey: async (_bytes, _name, opts) => {
        await opts?.onProgress?.({
          status: 'RUNNING_OCR',
          page: 1,
          totalPages: 1,
          message: 'OCR gabarito 1/1',
        });
        return {
          ok: true,
          board: 'CESGRANRIO',
          evaluation_mode: 'SINGLE_CHOICE',
          version_type: 'FINAL',
          ocr_applied: true,
          ocr_provider: 'ocr_space',
          ocr_pages_used: 1,
          ocr_requests_used: 1,
          raw_clean_text: '1 A 2 B 3 C 4 D',
          items: [
            { n: 1, status: 'VALID', value: 'A' },
            { n: 2, status: 'VALID', value: 'B' },
            { n: 4, status: 'VALID', value: 'D' },
            // Duplicado proposital no retorno do worker — nao deve repetir nem sobrescrever
            { n: 1, status: 'VALID', value: 'E' },
          ],
          void_numbers: [],
          warnings: [],
        };
      },
      extractOmr: async () => ({
        ok: false,
        omr_failed: true,
        reason: 'OMR MC em desenvolvimento',
        ocr_applied: true,
        ocr_provider: 'ocr_space',
        ocr_pages_used: 1,
        ocr_requests_used: 1,
        ocr_text: '1 A 2 C 3 C 4 D',
        items: [],
        crops: [],
      }),
    };

    const fakeGapRecovery: GapRecoveryProvider = {
      recoverGapBatch: async ({ missingNumbers }) => {
        gapCalls += 1;
        // 1a tentativa retorna Q#3 SEM alternativas (<2); 2a tentativa focada continua sem alternativas
        return {
          questions: missingNumbers.map((n) => ({
            n,
            questionType: 'SINGLE_CHOICE' as const,
            statement: `Enunciado recuperado da questão ${n}`,
            alternatives: null,
            sharedMaterialHint: null,
            recoveredByAi: true as const,
          })),
          inputTokens: 120,
          outputTokens: 60,
          model: 'fake-gemini',
          warnings: [],
        };
      },
    };

    const fakeKeyRecovery: KeyRecoveryProvider = {
      recoverMissingKeys: async ({ missingNumbers }) => ({
        items: [
          ...missingNumbers.map((n) => ({ n, status: 'VALID' as const, value: 'C' })),
          // Tenta sobrescrever #1 — deve ser ignorado
          { n: 1, status: 'VALID' as const, value: 'E' },
        ],
        inputTokens: 90,
        outputTokens: 20,
        model: 'fake-gemini',
        warnings: [],
      }),
    };

    const fakeAnswersRecovery: AnswersRecoveryProvider = {
      recoverAnswers: async () => ({
        items: [
          { n: 1, status: 'ANSWERED', value: 'A' },
          { n: 2, status: 'ANSWERED', value: 'C' },
          { n: 3, status: 'ANSWERED', value: 'C' },
          { n: 4, status: 'ANSWERED', value: 'D' },
        ],
        inputTokens: 80,
        outputTokens: 25,
        model: 'fake-gemini',
        warnings: [],
      }),
    };

    const fakeClassifier: TaxonomyClassifier = {
      providerName: 'mock',
      modelName: 'mock-fallback',
      classifyBatch: async ({ questions, catalog }) => ({
        items: questions.map((q) => ({
          n: q.n,
          matched_node_id: catalog[0]?.id ?? null,
          suggested_subject: null,
          suggested_path: [],
          confidence: 'HIGH' as const,
        })),
        inputTokens: 10,
        outputTokens: 10,
        provider: 'mock',
        model: 'mock-fallback',
      }),
    };

    const svc = new ProcessingJobService(handle.db, {
      storage,
      worker: fakeWorker,
      classifier: fakeClassifier,
      gapRecoveryProvider: fakeGapRecovery,
      keyRecoveryProvider: fakeKeyRecovery,
      answersRecoveryProvider: fakeAnswersRecovery,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'OMR',
      answerKeyVersionType: 'FINAL',
      boardHint: 'AUTO',
      examFile: { fileName: 'ibge.pdf', mimeType: 'application/pdf' },
      answerKeyFile: { fileName: 'gabarito.pdf', mimeType: 'application/pdf' },
      answerSheetFile: { fileName: 'folha.pdf', mimeType: 'application/pdf' },
    });

    const keys = created.job.storageKeysJson;
    await storage.putObject({
      key: keys.examPdfKey!,
      body: Buffer.from('%PDF-1.4 exam'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: keys.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 key'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: keys.answerSheetKey!,
      body: Buffer.from('%PDF-1.4 sheet'),
      contentType: 'application/pdf',
    });

    const finalJob = await svc.startJob(userId, created.job.id);
    expect(finalJob.status).toBe('READY_FOR_REVIEW');

    // Q#3 teve 1 retry focado (total 2 chamadas) e nao quebrou o draft
    expect(gapCalls).toBe(2);
    const draft = finalJob.draftPayloadJson as {
      questions: Array<{ n: number; a: unknown; g: { value: string | null }; u: { value: string | null } }>;
      validation: { review_required: number[] };
    };
    expect(draft.questions).toHaveLength(4);
    const q1 = draft.questions.find((q) => q.n === 1)!;
    const q3 = draft.questions.find((q) => q.n === 3)!;
    expect(q1.g.value).toBe('A'); // Nunca sobrescrito por E
    expect(q3.g.value).toBe('C'); // Recuperado por KEY_RECOVERY
    expect(q3.u.value).toBe('C'); // Recuperado por ANSWERS_RECOVERY
    expect(Array.isArray(q3.a) && q3.a.length >= 2).toBe(true);
    expect(draft.validation.review_required).toContain(3);

    // Ordem cronologica exata das sub-etapas
    const steps = finalJob.progressJson.steps!;
    const examLabels = steps.EXTRACT_EXAM!.substeps.map((s) => s.label);
    expect(examLabels).toEqual([
      'Enviando arquivo...',
      'Analisando PDF do caderno...',
      'Verificando camada de texto do PDF...',
      'Aplicando leitura OCR (página 2 de 2)...',
      'Identificando questões e metadados...',
      'Recuperando 1 questões faltantes com IA...',
      'Conferindo total de questões extraídas...',
    ]);

    const keyLabels = steps.EXTRACT_KEY!.substeps.map((s) => s.label);
    expect(keyLabels).toEqual([
      'Analisando PDF do gabarito...',
      'Aplicando OCR no gabarito (página 1 de 1)...',
      'Lendo tabela do gabarito oficial...',
      'Recuperando 1 itens faltantes do gabarito com IA...',
      'Vinculando respostas oficiais às questões...',
    ]);

    const ansLabels = steps.EXTRACT_ANSWERS!.substeps.map((s) => s.label);
    expect(ansLabels).toEqual([
      'Analisando folha de respostas...',
      'Aplicando OCR na folha de respostas...',
      'Lendo marcações...',
      'Recuperando marcações restantes com IA...',
    ]);

    // Verifica gravacao de telemetria KEY_RECOVERY e ANSWERS_RECOVERY
    const usageRows = await handle.db
      .select()
      .from(integrationUsageEvents)
      .where(eq(integrationUsageEvents.provider, 'GEMINI'));
    const ops = usageRows.map((r) => r.operation);
    expect(ops).toContain('GAP_RECOVERY');
    expect(ops).toContain('KEY_RECOVERY');
    expect(ops).toContain('ANSWERS_RECOVERY');
  });
});
