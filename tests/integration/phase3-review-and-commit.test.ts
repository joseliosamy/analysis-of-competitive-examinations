import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssessmentService } from '@/modules/assessment/service';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import { computeDraftSummary } from '@/modules/processing/draft-utils';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import { processingJobs, qbAnswerKeyVersions, users } from '@/server/db/schema';
import { seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';
import type { StorageProvider } from '@/server/storage/types';

const INSS_VOID_NUMBERS = new Set([28, 32, 39, 53, 79]);

function buildInss120Numbers() {
  // 5 anuladas (28, 32, 39, 53, 79) — marcadas como respondidas para bater exatamente:
  // 71 acertos validos + 5 anuladas (+1 cada) - 14 erros = 76 - 14 = 62,00
  const validNumbers = Array.from({ length: 120 }, (_, i) => i + 1).filter(
    (n) => !INSS_VOID_NUMBERS.has(n),
  );
  const wrongSet = new Set(validNumbers.slice(0, 14));
  const blankSet = new Set(validNumbers.slice(14, 44));
  return { wrongSet, blankSet };
}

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
    getObject: async (key) => {
      const b = store.get(key);
      if (!b) throw new Error(`Missing object: ${key}`);
      return b;
    },
    deleteObject: async (key) => {
      store.delete(key);
    },
    exists: async (key) => store.has(key),
  };
  return { store, storage };
}

function createInssWorker(options?: { omrFails?: boolean }): ExtractorWorkerClient {
  const { wrongSet, blankSet } = buildInss120Numbers();
  return {
    extractExam: async () => ({
      ok: true,
      questions: Array.from({ length: 120 }, (_, i) => ({
        n: i + 1,
        s: `Item ${i + 1}: Julgue o item oficial do concurso INSS 2016 referente a seguridade social.`,
        p: [Math.ceil((i + 1) / 15)],
        m: [],
      })),
      materials: [],
      missing_numbers: [],
      duplicated_numbers: [],
      warnings: [],
    }),
    extractKey: async () => ({
      ok: true,
      version_type: 'FINAL',
      items: Array.from({ length: 120 }, (_, i) => {
        const n = i + 1;
        return INSS_VOID_NUMBERS.has(n)
          ? { n, status: 'VOID', value: null }
          : { n, status: 'FINAL', value: 'TRUE' };
      }),
      void_numbers: Array.from(INSS_VOID_NUMBERS),
      warnings: [],
    }),
    extractOmr: async () => {
      if (options?.omrFails) {
        return {
          ok: false,
          omr_failed: true,
          reason: 'Não foi possível localizar as âncoras da folha de respostas.',
          items: [],
          crops: [],
        };
      }
      return {
        ok: true,
        omr_failed: false,
        reason: null,
        items: Array.from({ length: 120 }, (_, i) => {
          const n = i + 1;
          if (blankSet.has(n)) {
            return {
              n,
              status: 'BLANK' as const,
              value: null,
              confidence: 0.99,
              highlight_check: null,
            };
          }
          if (wrongSet.has(n)) {
            return {
              n,
              status: 'ANSWERED' as const,
              value: 'FALSE' as const,
              confidence: 0.95,
              highlight_check: null,
            };
          }
          return {
            n,
            status: 'ANSWERED' as const,
            value: 'TRUE' as const,
            confidence: 0.98,
            highlight_check: null,
          };
        }),
        crops: [],
      };
    },
  };
}

describe('Fase 3 (Integração PGlite) — Revisão, 3 Entradas, Export v2.0, Commit 62,00 e Limpeza', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'Candidato Fase 3', email: 'fase3@example.com', role: 'USER' })
      .returning();
    userId = u!.id;
    await seedCanonicalTaxonomy(handle.db);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('fluxo completo INSS 2016 (OMR): nota liquida exata 62,00, export v2.0 valido, idempotente e exclui folha temporaria', async () => {
    const { store, storage } = createMemoryStorage();
    const service = new ProcessingJobService(handle.db, {
      storage,
      worker: createInssWorker(),
    });

    const examPdf = Buffer.from('%PDF-1.4-inss-2016-phase3-omr');
    const keyPdf = Buffer.from('%PDF-1.4-inss-2016-key-phase3');
    const sheetJpg = Buffer.from('FAKE_JPG_SHEET_BYTES');

    const created = await service.createJob(userId, {
      answerInputMode: 'OMR',
      answerKeyVersionType: 'FINAL',
      examFile: { fileName: 'inss-2016.pdf', mimeType: 'application/pdf', sizeBytes: examPdf.length },
      answerKeyFile: { fileName: 'gab-final.pdf', mimeType: 'application/pdf', sizeBytes: keyPdf.length },
      answerSheetFile: { fileName: 'folha.jpg', mimeType: 'image/jpeg', sizeBytes: sheetJpg.length },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: examPdf,
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: keyPdf,
      contentType: 'application/pdf',
    });
    const sheetKey = created.job.storageKeysJson.answerSheetKey!;
    await storage.putObject({
      key: sheetKey,
      body: sheetJpg,
      contentType: 'image/jpeg',
    });

    const processed = await service.startJob(userId, created.job.id);
    expect(processed.status).toBe('READY_FOR_REVIEW');
    expect(store.has(sheetKey)).toBe(true);

    // Atualiza metadados via PATCH /draft
    const patched = await service.updateDraft(userId, created.job.id, {
      exam: {
        title: 'INSS 2016 — Técnico do Seguro Social',
        institution: 'INSS',
        board: 'CESPE / CEBRASPE',
        year: 2016,
        exam_date: '2016-05-15',
        positions: ['Técnico do Seguro Social'],
        scoring: {
          correct: 1,
          wrong: -1,
          blank: 0,
          void_policy: 'AWARD_TO_ALL',
          allow_negative: true,
        },
      },
      bookletCode: 'ALGA',
    });

    const parsedDraft = compactV2ImportSchema.parse(patched.draftPayloadJson);
    const liveSummary = computeDraftSummary(parsedDraft);
    expect(liveSummary.correctCount).toBe(71);
    expect(liveSummary.awardedVoidCount).toBe(5);
    expect(liveSummary.incorrectCount).toBe(14);
    expect(liveSummary.blankCount).toBe(30);
    expect(liveSummary.netScore).toBe(62);

    // Exportacao /export valida no compactV2ImportSchema com arrays estritos
    const exported = await service.exportJobDraft(userId, created.job.id);
    const exportCheck = compactV2ImportSchema.safeParse(exported.payload);
    expect(exportCheck.success).toBe(true);
    expect(Array.isArray(exported.payload.validation?.missing_numbers)).toBe(true);
    expect(Array.isArray(exported.payload.validation?.duplicated_numbers)).toBe(true);
    expect(Array.isArray(exported.payload.validation?.unresolved_answers)).toBe(true);
    expect(Array.isArray(exported.payload.validation?.unresolved_classifications)).toBe(true);
    expect(Array.isArray(exported.payload.validation?.review_required)).toBe(true);

    // Commit transacional + engine.ts + exclusao da folha temporaria
    const commit1 = await service.commitJob(userId, created.job.id);
    expect(commit1.alreadyCommitted).toBe(false);
    expect(commit1.answerSheetDeleted).toBe(true);
    expect(store.has(sheetKey)).toBe(false);

    // Idempotencia: segundo commit nao duplica prova
    const commit2 = await service.commitJob(userId, created.job.id);
    expect(commit2.alreadyCommitted).toBe(true);
    expect(commit2.examId).toBe(commit1.examId);

    // Verifica snapshot oficial calculado pelo engine.ts = 62,00
    const assessmentService = new AssessmentService(handle.db);
    const detail = await assessmentService.getExamAssessmentDetail(userId, commit1.examId);
    expect(detail.lastSnapshot).not.toBeNull();
    expect(detail.summary.netScore).toBe(62);
    expect(detail.summary.correctCount).toBe(71);
    expect(detail.summary.incorrectCount).toBe(14);
    expect(detail.summary.blankCount).toBe(30);
    expect(detail.summary.voidCount).toBe(5);

    // Verifica versao FINAL gravada em qb_answer_key_versions
    const keyVersions = await handle.db
      .select()
      .from(qbAnswerKeyVersions)
      .where(eq(qbAnswerKeyVersions.examId, commit1.examId));
    expect(keyVersions.length).toBeGreaterThanOrEqual(1);
    expect(keyVersions[0]?.versionType).toBe('FINAL');

    // Job marcado como COMMITTED
    const [jobAfter] = await handle.db
      .select()
      .from(processingJobs)
      .where(eq(processingJobs.id, created.job.id));
    expect(jobAfter?.status).toBe('COMMITTED');
    expect(jobAfter?.examId).toBe(commit1.examId);
  });

  it('fallback gracioso quando OMR falha: preserva caderno/gabarito e aceita troca para TEXT e MANUAL', async () => {
    const { store, storage } = createMemoryStorage();
    const service = new ProcessingJobService(handle.db, {
      storage,
      worker: createInssWorker({ omrFails: true }),
    });

    const examPdf = Buffer.from('%PDF-1.4-inss-2016-omr-fallback-unique');
    const keyPdf = Buffer.from('%PDF-1.4-inss-2016-key-fallback');
    const badSheet = Buffer.from('BLURRY_UNREADABLE_IMAGE');

    const created = await service.createJob(userId, {
      answerInputMode: 'OMR',
      answerKeyVersionType: 'PROVISIONAL',
      examFile: { fileName: 'prova-fallback.pdf', mimeType: 'application/pdf', sizeBytes: examPdf.length },
      answerKeyFile: { fileName: 'gab-prov.pdf', mimeType: 'application/pdf', sizeBytes: keyPdf.length },
      answerSheetFile: { fileName: 'folha-ruim.jpg', mimeType: 'image/jpeg', sizeBytes: badSheet.length },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: examPdf,
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: keyPdf,
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerSheetKey!,
      body: badSheet,
      contentType: 'image/jpeg',
    });

    const processed = await service.startJob(userId, created.job.id);
    expect(processed.status).toBe('READY_FOR_REVIEW');
    expect(processed.answerInputMode).toBe('MANUAL');
    expect(processed.warningsJson.length).toBeGreaterThan(0);

    // Envia respostas via TEXT (sequencia corrida de 120 caracteres com os mesmos numeros do INSS 2016)
    const { wrongSet, blankSet } = buildInss120Numbers();
    const continuous = Array.from({ length: 120 }, (_, i) => {
      const n = i + 1;
      if (blankSet.has(n)) return '-';
      if (wrongSet.has(n)) return 'E';
      return 'C';
    }).join('');

    const textRes = await service.updateAnswers(userId, created.job.id, {
      mode: 'TEXT',
      rawText: continuous,
    });
    expect(textRes.parseResult.appliedCount).toBe(120);
    expect(textRes.parseResult.errors).toEqual([]);
    expect(textRes.job.answerInputMode).toBe('TEXT');

    const draftAfterText = compactV2ImportSchema.parse(textRes.job.draftPayloadJson);
    expect(computeDraftSummary(draftAfterText).netScore).toBe(62);

    // Troca pontual via MANUAL (muda questao 1 de E para C -> nota sobe +2)
    const manualRes = await service.updateAnswers(userId, created.job.id, {
      mode: 'MANUAL',
      answers: [{ n: 1, status: 'ANSWERED', value: 'TRUE' }],
    });
    expect(manualRes.job.answerInputMode).toBe('MANUAL');
    const draftAfterManual = compactV2ImportSchema.parse(manualRes.job.draftPayloadJson);
    expect(computeDraftSummary(draftAfterManual).netScore).toBe(64);
    expect(store.has(created.job.storageKeysJson.answerSheetKey!)).toBe(true);
  });
});
