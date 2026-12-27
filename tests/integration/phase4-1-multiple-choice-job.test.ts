import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssessmentService } from '@/modules/assessment/service';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import { computeDraftSummary } from '@/modules/processing/draft-utils';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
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

function createFgvWorker(): ExtractorWorkerClient {
  return {
    extractExam: async () => ({
      ok: true,
      board: 'FGV',
      evaluation_mode: 'SINGLE_CHOICE',
      questions: [
        {
          n: 1,
          t: 'SINGLE_CHOICE',
          s: 'FGV Q1: Princípio constitucional da legalidade.',
          a: [
            ['A', 'Opção A'],
            ['B', 'Opção B'],
            ['C', 'Opção C'],
            ['D', 'Opção D'],
            ['E', 'Opção E'],
          ],
          p: [1],
          m: [],
        },
        {
          n: 2,
          t: 'SINGLE_CHOICE',
          s: 'FGV Q2: Concordância verbal.',
          a: [
            ['A', 'Opção A'],
            ['B', 'Opção B'],
            ['C', 'Opção C'],
            ['D', 'Opção D'],
            ['E', 'Opção E'],
          ],
          p: [1],
          m: [],
        },
        {
          n: 3,
          t: 'SINGLE_CHOICE',
          s: 'FGV Q3: Atos administrativos.',
          a: [
            ['A', 'Opção A'],
            ['B', 'Opção B'],
            ['C', 'Opção C'],
            ['D', 'Opção D'],
            ['E', 'Opção E'],
          ],
          p: [1],
          m: [],
        },
        {
          n: 4,
          t: 'SINGLE_CHOICE',
          s: 'FGV Q4: Questão anulada.',
          a: [
            ['A', 'Opção A'],
            ['B', 'Opção B'],
            ['C', 'Opção C'],
            ['D', 'Opção D'],
            ['E', 'Opção E'],
          ],
          p: [1],
          m: [],
        },
        {
          n: 5,
          t: 'SINGLE_CHOICE',
          s: 'FGV Q5: Questão em branco.',
          a: [
            ['A', 'Opção A'],
            ['B', 'Opção B'],
            ['C', 'Opção C'],
            ['D', 'Opção D'],
            ['E', 'Opção E'],
          ],
          p: [1],
          m: [],
        },
      ],
      materials: [],
      missing_numbers: [],
      duplicated_numbers: [],
      review_required: [],
      warnings: [],
    }),
    extractKey: async () => ({
      ok: true,
      board: 'FGV',
      evaluation_mode: 'SINGLE_CHOICE',
      version_type: 'FINAL',
      items: [
        { n: 1, status: 'VALID', value: 'A' },
        { n: 2, status: 'VALID', value: 'B' },
        { n: 3, status: 'VALID', value: 'C' },
        { n: 4, status: 'VOID', value: null },
        { n: 5, status: 'VALID', value: 'D' },
      ],
      void_numbers: [4],
      warnings: [],
    }),
    extractOmr: async () => ({
      ok: false,
      omr_failed: true,
      reason:
        'Leitura automática OMR para folha de múltipla escolha ainda em desenvolvimento; preencha na grade rápida ou por texto',
      items: [],
      crops: [],
    }),
  };
}

describe('Fase 4.1 (Integração PGlite) — FGV/Múltipla Escolha (+1 / 0 / 0), TEXT, MANUAL e Export v2.0', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'Candidato FGV', email: 'fgv@example.com', role: 'USER' })
      .returning();
    userId = u!.id;
    await seedCanonicalTaxonomy(handle.db);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('processa prova FGV com regra +1/0/0, fallback OMR, respostas via TEXT/MANUAL, engine.ts e export v2.0', async () => {
    const storage = createMemoryStorage();
    const service = new ProcessingJobService(handle.db, {
      storage,
      worker: createFgvWorker(),
    });

    const examPdf = Buffer.from('%PDF-1.4-fgv-sample');
    const keyPdf = Buffer.from('%PDF-1.4-fgv-key');
    const sheetImg = Buffer.from('FAKE_MC_SHEET');

    const created = await service.createJob(userId, {
      boardHint: 'FGV',
      answerInputMode: 'OMR',
      answerKeyVersionType: 'FINAL',
      examFile: { fileName: 'fgv-2026.pdf', mimeType: 'application/pdf', sizeBytes: examPdf.length },
      answerKeyFile: { fileName: 'fgv-gab.pdf', mimeType: 'application/pdf', sizeBytes: keyPdf.length },
      answerSheetFile: { fileName: 'folha.jpg', mimeType: 'image/jpeg', sizeBytes: sheetImg.length },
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
      body: sheetImg,
      contentType: 'image/jpeg',
    });

    const processed = await service.startJob(userId, created.job.id);
    expect(processed.status).toBe('READY_FOR_REVIEW');
    expect(processed.answerInputMode).toBe('MANUAL');
    expect(processed.warningsJson.some((w) => w.includes('múltipla escolha'))).toBe(true);

    const draftAfterStart = compactV2ImportSchema.parse(processed.draftPayloadJson);
    expect(draftAfterStart.exam.evaluation_mode).toBe('SINGLE_CHOICE');
    expect(draftAfterStart.exam.scoring?.correct).toBe(1);
    expect(draftAfterStart.exam.scoring?.wrong).toBe(0);
    expect(draftAfterStart.exam.scoring?.blank).toBe(0);
    expect(draftAfterStart.exam.scoring?.void_policy).toBe('AWARD_TO_ALL');
    expect(draftAfterStart.questions[0]?.t).toBe('SINGLE_CHOICE');
    expect(draftAfterStart.questions[0]?.a?.length).toBe(5);

    // Preenche via TEXT: 1=A (certo), 2=B (certo — B nao e branco!), 3=E (errado, 0 pts), 4=A (anulada -> +1 pt), 5=- (branco)
    const textRes = await service.updateAnswers(userId, created.job.id, {
      mode: 'TEXT',
      rawText: 'ABEA-',
    });
    expect(textRes.parseResult.errors).toEqual([]);
    const draftAfterText = compactV2ImportSchema.parse(textRes.job.draftPayloadJson);
    const previewSummary = computeDraftSummary(draftAfterText);
    expect(previewSummary.correctCount).toBe(2);
    expect(previewSummary.incorrectCount).toBe(1);
    expect(previewSummary.blankCount).toBe(1);
    expect(previewSummary.voidCount).toBe(1);
    expect(previewSummary.netScore).toBe(3);

    // Atualiza Q3 para C via MANUAL -> nota sobe para 4 (3 certas + 1 anulada)
    const manualRes = await service.updateAnswers(userId, created.job.id, {
      mode: 'MANUAL',
      answers: [{ n: 3, status: 'ANSWERED', value: 'C' }],
    });
    const draftAfterManual = compactV2ImportSchema.parse(manualRes.job.draftPayloadJson);
    expect(computeDraftSummary(draftAfterManual).netScore).toBe(4);

    // Export JSON v2.0 valido
    const exported = await service.exportJobDraft(userId, created.job.id);
    expect(compactV2ImportSchema.safeParse(exported.payload).success).toBe(true);

    // Commit e snapshot oficial via engine.ts (+1/0/0, AWARD_TO_ALL -> AWARD_ALL)
    const commitRes = await service.commitJob(userId, created.job.id);
    const assessment = new AssessmentService(handle.db);
    const detail = await assessment.getExamAssessmentDetail(userId, commitRes.examId);
    expect(detail.summary.netScore).toBe(4);
    expect(detail.summary.correctCount).toBe(3);
    expect(detail.summary.incorrectCount).toBe(0);
    expect(detail.summary.blankCount).toBe(1);
    expect(detail.summary.voidCount).toBe(1);
  });
});
