import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import { runBatchedClassification } from '@/modules/processing/classifier/batch-runner';
import type { TaxonomyClassifier } from '@/modules/processing/classifier/types';
import { computeDraftSummary } from '@/modules/processing/draft-utils';
import { ProcessingJobService } from '@/modules/processing/service';
import { WorkerExtractionError, type ExtractorWorkerClient } from '@/modules/processing/worker-client';
import { createIsolatedTestDatabase } from '@/server/db';
import { canonicalSubjects, canonicalTopicNodes, taxonomySuggestions, users } from '@/server/db/schema';
import { ensureCanonicalTaxonomyPath, seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';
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

describe('Trava de Completude, Metadados Automáticos, Auto-Criação de Taxonomia e Gabarito A–E', () => {
  let dbCtx: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const userId = '00000000-0000-4000-8000-000000000095';

  beforeAll(async () => {
    dbCtx = await createIsolatedTestDatabase();
    await dbCtx.db.insert(users).values({
      id: userId,
      email: 'gate-autotax@example.com',
      name: 'Gate AutoTax Test',
      emailVerified: true,
      role: 'USER',
    });
    await seedCanonicalTaxonomy(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('Trava de Completude aborta em INCOMPLETE_EXTRACTION (38/50) sem chamar o TaxonomyClassifier', async () => {
    const storage = createMemoryStorage();
    const questions38 = Array.from({ length: 38 }, (_, i) => ({
      n: i + 1,
      t: 'SINGLE_CHOICE',
      s: `Questão ${i + 1} extraída do caderno IBGE.`,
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
    const keyItems50 = Array.from({ length: 50 }, (_, i) => ({
      n: i + 1,
      status: 'VALID',
      value: ['A', 'B', 'C', 'D', 'E'][i % 5]!,
    }));

    const worker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        metadata: {
          orgao: 'IBGE',
          banca: 'Fundação Cesgranrio',
          cargo: 'Recenseador',
          ano: 2010,
          caderno: 'Prova Branca',
          titulo: 'IBGE — Recenseador (2010)',
          expected_questions_from_cover: 50,
        },
        expected_questions_from_cover: 50,
        context_snippets: [{ missing: 39, after_question: 38, excerpt: 'E) Última opção da Q38.' }],
        questions: questions38,
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        warnings: [],
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        version_type: 'FINAL' as const,
        items: keyItems50,
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const classifySpy = vi.fn();
    const classifier: TaxonomyClassifier = {
      providerName: 'mock-spy',
      modelName: 'test-model',
      classifyBatch: classifySpy,
    };

    const svc = new ProcessingJobService(dbCtx.db, { storage, worker, classifier });
    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ibge.pdf', mimeType: 'application/pdf', sizeBytes: 128 },
      answerKeyFile: { fileName: 'gab_ibge.pdf', mimeType: 'application/pdf', sizeBytes: 64 },
      answerKeyVersionType: 'FINAL',
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-incomplete'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-key-50'),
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
    expect(diag?.extracted_count).toBe(38);
    expect(diag?.expected_total).toBe(50);
    expect(diag?.missing_question_numbers).toHaveLength(12);
    expect(diag?.missing_question_numbers?.[0]).toBe(39);
    expect(diag?.context_snippets?.[0]?.missing).toBe(39);
    // ZERO chamadas à IA!
    expect(classifySpy).not.toHaveBeenCalled();

    const saved = await svc.getJobForUser(userId, created.job.id);
    expect(saved?.status).toBe('FAILED');
  });

  it('auto-cria taxonomia nova (Geografia > Demografia) de forma idempotente com 0 pendências', async () => {
    const storage = createMemoryStorage();
    const dummyWorker: ExtractorWorkerClient = {
      extractExam: vi.fn(async () => ({
        ok: true,
        board: 'CESGRANRIO',
        evaluation_mode: 'SINGLE_CHOICE',
        metadata: {
          orgao: 'IBGE',
          banca: 'Fundação Cesgranrio',
          cargo: 'Recenseador',
          ano: 2010,
          caderno: 'Prova Branca',
          titulo: 'IBGE — Recenseador (2010)',
          expected_questions_from_cover: 2,
        },
        questions: [
          {
            n: 1,
            t: 'SINGLE_CHOICE',
            s: 'Sobre a taxa de natalidade e crescimento demográfico no Brasil.',
            a: [
              ['A', 'Opção A'],
              ['B', 'Opção B'],
              ['C', 'Opção C'],
              ['D', 'Opção D'],
            ] as Array<[string, string | null]>,
            p: [1],
            m: [],
          },
          {
            n: 2,
            t: 'SINGLE_CHOICE',
            s: 'Acerca da migração interna e densidade demográfica.',
            a: [
              ['A', 'Opção A'],
              ['B', 'Opção B'],
              ['C', 'Opção C'],
              ['D', 'Opção D'],
            ] as Array<[string, string | null]>,
            p: [1],
            m: [],
          },
        ],
        materials: [],
        missing_numbers: [],
        duplicated_numbers: [],
        warnings: [],
      })),
      extractKey: vi.fn(async () => ({
        ok: true,
        version_type: 'FINAL' as const,
        items: [
          { n: 1, status: 'VALID', value: 'B' },
          { n: 2, status: 'VALID', value: 'D' },
        ],
        void_numbers: [],
        warnings: [],
      })),
      extractOmr: vi.fn(),
    };

    const autoTaxClassifier: TaxonomyClassifier = {
      providerName: 'mock-auto-tax',
      modelName: 'test-model',
      classifyBatch: async () => ({
        provider: 'mock-auto-tax',
        model: 'test-model',
        items: [
          {
            n: 1,
            matched_node_id: null,
            suggested_subject: 'Geografia',
            suggested_path: ['Demografia'],
            confidence: 'HIGH',
          },
          {
            n: 2,
            matched_node_id: null,
            suggested_subject: 'GEOGRAFIA',
            suggested_path: ['Demográfia'], // acento e caixa diferentes — deve reutilizar o mesmo nó!
            confidence: 'HIGH',
          },
        ],
      }),
    };

    const svc = new ProcessingJobService(dbCtx.db, {
      storage,
      worker: dummyWorker,
      classifier: autoTaxClassifier,
    });

    const created = await svc.createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'ibge_completo.pdf', mimeType: 'application/pdf', sizeBytes: 256 },
      answerKeyFile: { fileName: 'gab_ibge_2.pdf', mimeType: 'application/pdf', sizeBytes: 64 },
      answerKeyVersionType: 'FINAL',
    });

    await storage.putObject({
      key: created.job.storageKeysJson.examPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-complete-2'),
      contentType: 'application/pdf',
    });
    await storage.putObject({
      key: created.job.storageKeysJson.answerKeyPdfKey!,
      body: Buffer.from('%PDF-1.4 ibge-key-2'),
      contentType: 'application/pdf',
    });

    const done = await svc.startJob(userId, created.job.id);
    expect(done.status).toBe('READY_FOR_REVIEW');

    const draft = compactV2ImportSchema.parse(done.draftPayloadJson);
    // Metadados pré-preenchidos automaticamente da capa
    expect(draft.exam.title).toBe('IBGE — Recenseador (2010)');
    expect(draft.exam.institution).toBe('IBGE');
    expect(draft.exam.board).toBe('Fundação Cesgranrio');
    expect(draft.exam.year).toBe(2010);
    expect(draft.exam.positions).toEqual(['Recenseador']);
    expect(draft.booklets[0]?.code).toBe('Prova Branca');

    // Zero pendências de classificação!
    expect(draft.questions.every((q) => q.c.length > 0)).toBe(true);
    expect(draft.validation?.unresolved_classifications).toEqual([]);
    expect(draft.validation?.review_required).toEqual([]);

    // Idempotência: apenas 1 matéria "Geografia" e 1 assunto "Demografia" criados
    const geoSubjects = await dbCtx.db
      .select()
      .from(canonicalSubjects)
      .where(eq(canonicalSubjects.normalizedName, 'geografia'));
    expect(geoSubjects).toHaveLength(1);

    const demoNodes = await dbCtx.db
      .select()
      .from(canonicalTopicNodes)
      .where(eq(canonicalTopicNodes.subjectId, geoSubjects[0]!.id));
    expect(demoNodes).toHaveLength(1);

    // Zero sugestões PENDING criadas
    const pendingSuggestions = await dbCtx.db
      .select()
      .from(taxonomySuggestions)
      .where(eq(taxonomySuggestions.jobId, created.job.id));
    expect(pendingSuggestions).toHaveLength(0);

    // Garante idempotência direta também em ensureCanonicalTaxonomyPath
    const nodeAgain = await ensureCanonicalTaxonomyPath(dbCtx.db, '  GEOGRAFIA ', ['demografia']);
    expect(nodeAgain.id).toBe(demoNodes[0]!.id);

    // Confirma recálculo imediato da nota líquida ao alterar gabarito oficial A–E
    const summaryBefore = computeDraftSummary({
      ...draft,
      questions: draft.questions.map((q) =>
        q.n === 1 ? { ...q, u: { status: 'ANSWERED', value: 'C' }, g: { status: 'UNKNOWN', value: null } } : q,
      ),
    });
    expect(summaryBefore.netScore).toBe(0);
    expect(summaryBefore.unknownKeyCount).toBe(1);

    const summaryAfter = computeDraftSummary({
      ...draft,
      questions: draft.questions.map((q) =>
        q.n === 1 ? { ...q, u: { status: 'ANSWERED', value: 'C' }, g: { status: 'FINAL', value: 'C' } } : q,
      ),
    });
    expect(summaryAfter.netScore).toBe(1);
    expect(summaryAfter.correctCount).toBe(1);
    expect(summaryAfter.unknownKeyCount).toBe(0);
  });

  it('runBatchedClassification mantém 0 pendências quando IA cria novo caminho', async () => {
    const initialDraft = compactV2ImportSchema.parse({
      schema_version: '2.0',
      prompt_version: '2.0.1',
      exam: {
        title: 'Teste Auto Tax',
        institution: null,
        contest: null,
        board: 'CESGRANRIO',
        year: 2024,
        exam_date: null,
        positions: [],
        evaluation_mode: 'SINGLE_CHOICE',
        scoring: { correct: 1, wrong: 0, blank: 0, void_policy: 'EXCLUDE_FROM_TOTAL', allow_negative: false },
      },
      booklets: [{ id: 'B1', code: 'A', version: null, expected_questions: 1 }],
      documents: [{ id: 'D1', kind: 'EXAM', file_name: 'a.pdf' }],
      materials: [],
      taxonomies: [],
      questions: [
        {
          n: 1,
          booklet: 'B1',
          t: 'SINGLE_CHOICE',
          s: 'Questão de Estatística Descritiva.',
          a: [['A', '1'], ['B', '2'], ['C', '3'], ['D', '4']],
          m: [],
          p: [1],
          c: [],
          g: { status: 'VALID', value: 'A' },
          u: { status: 'NOT_PROVIDED', value: null },
        },
      ],
      validation: {
        expected_questions: 1,
        extracted_questions: 1,
        missing_numbers: [],
        duplicated_numbers: [],
        unresolved_answers: [],
        unresolved_classifications: [1],
        review_required: [],
      },
    });

    const created = await new ProcessingJobService(dbCtx.db).createJob(userId, {
      answerInputMode: 'MANUAL',
      examFile: { fileName: 'est.pdf', mimeType: 'application/pdf', sizeBytes: 10 },
    });

    const outcome = await runBatchedClassification(dbCtx.db, created.job.id, initialDraft, {
      providerName: 'mock-est',
      modelName: 'test-model',
      classifyBatch: async () => ({
        provider: 'mock-est',
        model: 'test-model',
        items: [
          {
            n: 1,
            matched_node_id: null,
            suggested_subject: 'Estatística',
            suggested_path: ['Estatística Descritiva', 'Média e Mediana'],
            confidence: 'HIGH',
          },
        ],
      }),
    });

    expect(outcome.completed).toBe(true);
    expect(outcome.classifiedCount).toBe(1);
    expect(outcome.draft.validation?.unresolved_classifications).toEqual([]);
    expect(outcome.draft.taxonomies[0]?.subject).toBe('Estatística');
    expect(outcome.draft.taxonomies[0]?.path).toEqual(['Estatística Descritiva', 'Média e Mediana']);
  });
});
