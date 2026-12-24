import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  compactV2ImportSchema,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import { runBatchedClassification } from '@/modules/processing/classifier/batch-runner';
import {
  type BatchClassificationInput,
  ClassifierRateLimitError,
  type TaxonomyClassifier,
} from '@/modules/processing/classifier/types';
import { persistExamSourceToQb } from '@/modules/processing/qb-persistence';
import { ProcessingJobService } from '@/modules/processing/service';
import type { ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  exams,
  processingJobs,
  taxonomySuggestions,
  users,
} from '@/server/db/schema';
import {
  loadCanonicalTaxonomyCatalog,
  seedCanonicalTaxonomy,
  serializeCatalogForPrompt,
} from '@/server/db/seeds/canonical-taxonomy';
import type { StorageProvider } from '@/server/storage/types';

function makeInss120Draft(): CompactV2ImportPayload {
  return {
    schema_version: '2.0',
    prompt_version: '2.0.1',
    exam: {
      title: 'Concurso Público INSS 2016 - Técnico do Seguro Social',
      institution: 'INSS',
      contest: 'INSS 2016',
      board: 'CESPE / CEBRASPE',
      year: 2016,
      exam_date: '2016-05-15',
      positions: ['Técnico do Seguro Social'],
      evaluation_mode: 'TRUE_FALSE',
      scoring: {
        correct: 1,
        wrong: -1,
        blank: 0,
        void_policy: 'AWARD_TO_ALL',
        allow_negative: true,
      },
    },
    booklets: [{ id: 'B1', code: 'ALGA', version: '1', expected_questions: 120 }],
    documents: [
      { id: 'D1', kind: 'EXAM', file_name: 'inss_2016.pdf' },
      { id: 'D2', kind: 'OFFICIAL_ANSWER_KEY', file_name: 'gab_definitivo.pdf' },
      { id: 'D3', kind: 'CANDIDATE_ANSWERS', file_name: 'folha_secreta_cpf_12345678900.jpg' },
    ],
    materials: [
      {
        id: 'M001',
        type: 'TEXT',
        content: 'Texto base I exclusivo das questões 1 a 15.',
        document_ref: 'D1',
        pages: [1],
      },
      {
        id: 'M002',
        type: 'TEXT',
        content: 'Texto base II irrelevante para questões 1 a 15.',
        document_ref: 'D1',
        pages: [4],
      },
    ],
    taxonomies: [],
    questions: Array.from({ length: 120 }, (_, i) => {
      const n = i + 1;
      return {
        n,
        booklet: 'B1',
        t: 'TRUE_FALSE',
        s: `Item ${n}: Julgue a assertiva oficial do INSS 2016 sobre previdência social.`,
        m: n <= 15 ? ['M001'] : n >= 50 && n <= 60 ? ['M002'] : [],
        p: [Math.ceil(n / 15)],
        c: [],
        g: { status: n === 28 ? 'VOID' : 'FINAL', value: n === 28 ? null : 'TRUE' },
        u: { status: 'ANSWERED', value: 'FALSE' },
      };
    }),
    validation: {
      expected_questions: 120,
      extracted_questions: 120,
      missing_numbers: [],
      duplicated_numbers: [],
      unresolved_answers: [],
      unresolved_classifications: Array.from({ length: 120 }, (_, i) => i + 1),
      review_required: [],
    },
  };
}

describe('Fase 2 (Integração PGlite) — Classificação com IA em lotes, Privacidade e Retomada', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;
  let examId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({
        name: 'Maria Candidata Privada',
        email: 'maria.privada@example.com',
        role: 'USER',
      })
      .returning();
    userId = u!.id;

    const [e] = await handle.db
      .insert(exams)
      .values({
        userId,
        name: 'INSS 2016 Privado',
        board: 'CESPE / CEBRASPE',
        examYear: 2016,
        takenAt: '2016-05-15',
        evaluationMode: 'TRUE_FALSE',
      })
      .returning();
    examId = e!.id;

    // Seed idempotente (executa 2x para confirmar que nao duplica)
    const first = await seedCanonicalTaxonomy(handle.db);
    expect(first.subjectsInserted).toBe(9);
    const second = await seedCanonicalTaxonomy(handle.db);
    expect(second.subjectsInserted).toBe(0);
    expect(second.topicsInserted).toBe(0);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('garante privacidade estrita, integridade textual, retry/pausa 429 no lote 4, retomada exata 4-8, LOW e sugestoes PENDING', async () => {
    const initialDraft = makeInss120Draft();
    const originalStatements = initialDraft.questions.map((q) => q.s);
    const originalMaterials = structuredClone(initialDraft.materials);

    const catalog = await loadCanonicalTaxonomyCatalog(handle.db);
    expect(catalog.length).toBeGreaterThan(50);
    const serialized = serializeCatalogForPrompt(catalog);
    expect(serialized).toContain(' | Direito Previdenciário > ');

    const canonicalCountBefore = (await handle.db.select().from(canonicalTopicNodes)).length;
    const subjectCountBefore = (await handle.db.select().from(canonicalSubjects)).length;

    const validNodeId = catalog[0]!.id;

    const [job] = await handle.db
      .insert(processingJobs)
      .values({
        userId,
        examId,
        status: 'CLASSIFYING',
        answerInputMode: 'OMR',
        draftPayloadJson: initialDraft as unknown as Record<string, unknown>,
      })
      .returning();

    const capturedPayloads: BatchClassificationInput[] = [];
    const sentQuestionNumbersFirstRun: number[] = [];

    // 1a execucao: sucesso nos lotes 1..3, erro 429 persistente no lote 4 (q.n=46..60 de 8 lotes)
    const failingClassifier: TaxonomyClassifier = {
      providerName: 'mock-429',
      modelName: 'test-model',
      classifyBatch: async (input) => {
        capturedPayloads.push(input);
        if (input.questions[0]?.n === 46) {
          throw new ClassifierRateLimitError('Rate limit 429 simulado no lote 4', 429, 1);
        }
        sentQuestionNumbersFirstRun.push(...input.questions.map((q) => q.n));
        return {
          provider: 'mock-429',
          model: 'test-model',
          items: input.questions.map((q) => {
            if (q.n === 2) {
              // Baixa confianca -> deve ir para review_required
              return {
                n: q.n,
                matched_node_id: validNodeId,
                suggested_subject: null,
                suggested_path: [],
                confidence: 'LOW' as const,
              };
            }
            if (q.n === 3) {
              // Caminho novo -> taxonomy_suggestions PENDING, nao polui catalogo canonico
              return {
                n: q.n,
                matched_node_id: null,
                suggested_subject: 'Direito Previdenciário',
                suggested_path: ['Tópico Inédito Experimental'],
                confidence: 'MEDIUM' as const,
              };
            }
            return {
              n: q.n,
              matched_node_id: validNodeId,
              suggested_subject: null,
              suggested_path: [],
              confidence: 'HIGH' as const,
            };
          }),
        };
      },
    };

    const firstRun = await runBatchedClassification(
      handle.db,
      job!.id,
      initialDraft,
      failingClassifier,
      { batchSize: 15, maxRetriesPerBatch: 1, baseDelayMs: 1, sleepFn: async () => undefined },
    );

    expect(firstRun.completed).toBe(false);
    expect(firstRun.batchesDoneTotal).toBe(3);
    expect(firstRun.batchesTotal).toBe(8);
    expect(sentQuestionNumbersFirstRun).toHaveLength(45);

    // 1. PRIVACIDADE ESTRITA: inspeciona todo payload enviado ao classificador
    for (const payload of capturedPayloads) {
      const jsonStr = JSON.stringify(payload.questions);
      expect(jsonStr).not.toContain('Maria Candidata Privada');
      expect(jsonStr).not.toContain('maria.privada@example.com');
      expect(jsonStr).not.toContain('12345678900');
      expect(jsonStr).not.toContain(userId);
      for (const q of payload.questions) {
        expect(Object.keys(q).sort()).toEqual(['materials', 'n', 's']);
        // Envia apenas materiais referenciados em q.m
        if (q.n <= 15) {
          expect(q.materials).toEqual(['Texto base I exclusivo das questões 1 a 15.']);
        } else if (q.n >= 50 && q.n <= 60) {
          expect(q.materials).toEqual(['Texto base II irrelevante para questões 1 a 15.']);
        } else {
          expect(q.materials).toEqual([]);
        }
      }
    }

    // 2. RETOMADA: le do banco o estado pausado e envia SOMENTE os lotes 4..8
    const sentQuestionNumbersResume: number[] = [];
    const resumeClassifier: TaxonomyClassifier = {
      providerName: 'mock-resume',
      modelName: 'test-model',
      classifyBatch: async (input) => {
        sentQuestionNumbersResume.push(...input.questions.map((q) => q.n));
        return {
          provider: 'mock-resume',
          model: 'test-model',
          items: input.questions.map((q) => ({
            n: q.n,
            matched_node_id: validNodeId,
            suggested_subject: null,
            suggested_path: [],
            confidence: 'HIGH' as const,
          })),
        };
      },
    };

    const persistedDraft = compactV2ImportSchema.parse(firstRun.draft);
    const secondRun = await runBatchedClassification(
      handle.db,
      job!.id,
      persistedDraft,
      resumeClassifier,
      { batchSize: 15, maxRetriesPerBatch: 1, baseDelayMs: 1, sleepFn: async () => undefined },
    );

    expect(secondRun.completed).toBe(true);
    expect(sentQuestionNumbersResume).toHaveLength(75); // 120 - 45 = 75 (somente lotes 4..8!)
    expect(sentQuestionNumbersResume[0]).toBe(46);
    expect(sentQuestionNumbersResume[74]).toBe(120);

    // 3. INTEGRIDADE TEXTUAL: 100% de s e materials identicos byte a byte
    expect(secondRun.draft.questions.map((q) => q.s)).toEqual(originalStatements);
    expect(secondRun.draft.materials).toEqual(originalMaterials);

    // 4. CONFIANCA LOW & SUGESTOES PENDING sem poluir catalogo canonico
    const suggestions = await handle.db
      .select()
      .from(taxonomySuggestions)
      .where(eq(taxonomySuggestions.jobId, job!.id));
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.questionNumber).toBe(3);
    expect(suggestions[0]?.status).toBe('PENDING');

    expect((await handle.db.select().from(canonicalSubjects)).length).toBe(subjectCountBefore);
    expect((await handle.db.select().from(canonicalTopicNodes)).length).toBe(canonicalCountBefore);

    expect(secondRun.draft.validation?.review_required).toContain(2); // LOW
    expect(secondRun.draft.validation?.review_required).toContain(3); // sugestao nova continua em review_required
    expect(secondRun.draft.validation?.unresolved_classifications).toEqual([]); // aplicada no rascunho da prova
    expect(secondRun.draft.questions.find((q) => q.n === 3)?.c.length).toBeGreaterThan(0);

    // 5. CONTRATO v2.0: rascunho final 120 itens passa integralmente em compactV2ImportSchema
    const finalParse = compactV2ImportSchema.safeParse(secondRun.draft);
    expect(finalParse.success).toBe(true);
  });

  it('executa TaxonomyClassifier quando reused_exam_source = true mas a prova reutilizada ainda nao possui taxonomia', async () => {
    const store = new Map<string, Buffer>();
    const memoryStorage: StorageProvider = {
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

    let classifierCalls = 0;
    const spyClassifier: TaxonomyClassifier = {
      providerName: 'spy',
      modelName: 'spy',
      classifyBatch: async () => {
        classifierCalls += 1;
        return { items: [], provider: 'spy', model: 'spy' };
      },
    };

    const unusedWorker: ExtractorWorkerClient = {
      extractExam: async () => {
        throw new Error('Nao deve chamar extractExam');
      },
      extractKey: async () => {
        throw new Error('Nao deve chamar extractKey');
      },
      extractOmr: async () => {
        throw new Error('Nao deve chamar extractOmr');
      },
    };

    const pdfBytes = Buffer.from('%PDF-1.4-phase2-reuse-bypass-ai');
    const { createHash } = await import('node:crypto');
    const sha = createHash('sha256').update(pdfBytes).digest('hex');

    await persistExamSourceToQb(handle.db, {
      userId,
      examId,
      examTitle: 'INSS Reuse AI Bypass',
      examFileSha256: sha,
      materials: [],
      questions: [
        {
          n: 1,
          statement: 'Questão já existente para provar bypass de IA.',
          pages: [1],
          officialStatus: 'FINAL',
          officialValue: 'TRUE',
        },
      ],
    });

    const service = new ProcessingJobService(handle.db, {
      storage: memoryStorage,
      worker: unusedWorker,
      classifier: spyClassifier,
    });

    const created = await service.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'reused.pdf', mimeType: 'application/pdf', sizeBytes: pdfBytes.length },
    });
    await memoryStorage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: pdfBytes,
      contentType: 'application/pdf',
    });

    const finished = await service.startJob(userId, created.job.id);
    expect(finished.reusedExamSource).toBe(true);
    expect(finished.status).toBe('READY_FOR_REVIEW');
    expect(classifierCalls).toBe(1);
  });
});
