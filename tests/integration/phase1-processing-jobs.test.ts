import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appendAnswerKeyVersion,
  findReusableExamBySha256,
  persistExamSourceToQb,
} from '@/modules/processing/qb-persistence';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import { exams, qbAnswerKeyVersions, users } from '@/server/db/schema';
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

describe('Fase 1 (Integração PGlite) — Processing Jobs, Reuse qb_* e Fallback OMR', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;
  let examId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'Candidato Teste', email: 'phase1@test.local', role: 'USER' })
      .returning();
    userId = u!.id;

    const [e] = await handle.db
      .insert(exams)
      .values({
        userId,
        name: 'INSS 2016 Teste',
        board: 'CESPE / CEBRASPE',
        examYear: 2016,
        takenAt: '2016-05-15',
        evaluationMode: 'TRUE_FALSE',
      })
      .returning();
    examId = e!.id;
  });

  afterAll(async () => {
    await handle.close();
  });

  it('persiste PROVISIONAL e FINAL separadamente em qb_answer_key_versions e reaproveita prova via SHA-256', async () => {
    const fakeSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    await persistExamSourceToQb(handle.db, {
      userId,
      examId,
      examTitle: 'INSS 2016',
      board: 'CESPE / CEBRASPE',
      examYear: 2016,
      examFileName: 'inss_2016.pdf',
      examFileSha256: fakeSha,
      keyVersionType: 'PRELIMINARY',
      keyLabel: 'Gabarito Preliminar',
      materials: [{ materialKey: 'M001', type: 'TEXT', content: 'Texto base I', pages: [1] }],
      questions: [
        {
          n: 1,
          statement: 'Questão 1 teste completa para reaproveitamento.',
          materialRefs: ['M001'],
          pages: [1],
          officialStatus: 'PROVISIONAL',
          officialValue: 'TRUE',
        },
        {
          n: 2,
          statement: 'Questão 2 que será anulada no definitivo.',
          pages: [1],
          officialStatus: 'PROVISIONAL',
          officialValue: 'FALSE',
        },
      ],
    });

    await appendAnswerKeyVersion(handle.db, {
      userId,
      examId,
      versionType: 'FINAL',
      label: 'Gabarito Definitivo',
      answersByNumber: new Map([
        [1, { isVoid: false, value: 'TRUE' }],
        [2, { isVoid: true, value: null }],
      ]),
    });

    const versions = await handle.db
      .select()
      .from(qbAnswerKeyVersions)
      .where(eq(qbAnswerKeyVersions.examId, examId));
    expect(versions).toHaveLength(2);
    expect(versions.some((v) => v.versionType === 'PRELIMINARY' && !v.isCurrent)).toBe(true);
    expect(versions.some((v) => v.versionType === 'FINAL' && v.isCurrent)).toBe(true);

    const reused = await findReusableExamBySha256(handle.db, fakeSha);
    expect(reused).not.toBeNull();
    expect(reused?.questions).toHaveLength(2);
    expect(reused?.questions[1]?.officialStatus).toBe('VOID');
  });

  it('pula /extract/exam e /extract/key no 2º job com mesmo PDF e aplica fallback gracioso se OMR falhar', async () => {
    const storage = createMemoryStorage();
    let examExtractCalls = 0;
    let keyExtractCalls = 0;

    const mockWorker: ExtractorWorkerClient = {
      extractExam: async () => {
        examExtractCalls += 1;
        return {
          ok: true,
          questions: [{ n: 1, s: 'Questão extraída pelo worker.', p: [1], m: [] }],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          warnings: [],
        };
      },
      extractKey: async () => {
        keyExtractCalls += 1;
        return {
          ok: true,
          version_type: 'FINAL',
          items: [{ n: 1, status: 'FINAL', value: 'TRUE' }],
          void_numbers: [],
          warnings: [],
        };
      },
      extractOmr: async () => ({
        ok: false,
        omr_failed: true,
        reason: 'Layout da folha não reconhecido.',
        items: [],
        crops: [],
      }),
    };

    const service = new ProcessingJobService(handle.db, { storage, worker: mockWorker });

    // Primeiro persiste um PDF especifico com SHA conhecido
    const pdfBytes = Buffer.from('%PDF-1.4-reusable-inss-test');
    const { createHash } = await import('node:crypto');
    const pdfSha = createHash('sha256').update(pdfBytes).digest('hex');

    await persistExamSourceToQb(handle.db, {
      userId,
      examId,
      examTitle: 'INSS Reusável',
      examFileSha256: pdfSha,
      materials: [],
      questions: [
        {
          n: 1,
          statement: 'Questão já cadastrada em qb_* para teste de cache SHA-256.',
          pages: [1],
          officialStatus: 'FINAL',
          officialValue: 'TRUE',
        },
      ],
    });

    const created = await service.createJob(userId, {
      answerInputMode: 'OMR',
      examFile: { fileName: 'prova.pdf', mimeType: 'application/pdf', sizeBytes: pdfBytes.length },
      answerSheetFile: { fileName: 'folha.jpg', mimeType: 'image/jpeg', sizeBytes: 100 },
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: pdfBytes,
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerSheetKey!,
      body: Buffer.from('fake-img'),
      contentType: 'image/jpeg',
    });

    const finished = await service.startJob(userId, created.job.id);

    expect(finished.status).toBe('READY_FOR_REVIEW');
    expect(finished.reusedExamSource).toBe(true);
    expect(examExtractCalls).toBe(0);
    expect(keyExtractCalls).toBe(0);
    // Fallback gracioso do OMR: preservou prova e mudou para MANUAL com warning
    expect(finished.answerInputMode).toBe('MANUAL');
    expect(finished.warningsJson.some((w) => w.includes('Layout da folha'))).toBe(true);
    expect(finished.draftPayloadJson).not.toBeNull();
  });
});
