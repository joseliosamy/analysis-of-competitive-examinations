import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  GeminiTaxonomyClassifier,
  getTaxonomyClassifier,
  MockTaxonomyClassifier,
} from '@/modules/processing/classifier';
import { runBatchedClassification } from '@/modules/processing/classifier/batch-runner';
import { createIsolatedTestDatabase } from '@/server/db';
import { canonicalSubjects, processingJobs, users } from '@/server/db/schema';
import { parseServerEnv } from '@/server/env';

describe('Diagnóstico Gemini — normalização env, sem fallback silencioso e bootstrap do catálogo', () => {
  it('aceita CLASSIFIER_PROVIDER case-insensitive (GEMINI / gemini)', () => {
    expect(parseServerEnv({ CLASSIFIER_PROVIDER: 'GEMINI' }).CLASSIFIER_PROVIDER).toBe('gemini');
    expect(parseServerEnv({ CLASSIFIER_PROVIDER: 'gemini' }).CLASSIFIER_PROVIDER).toBe('gemini');
    expect(parseServerEnv({ CLASSIFIER_PROVIDER: 'MOCK' }).CLASSIFIER_PROVIDER).toBe('mock');
  });

  it('instancia GeminiTaxonomyClassifier com CLASSIFIER_PROVIDER=gemini e nunca cai para mock sem chave', () => {
    const classifier = getTaxonomyClassifier({
      CLASSIFIER_PROVIDER: 'GEMINI',
      GEMINI_API_KEY: 'fake-key-for-unit-test',
      GEMINI_CLASSIFIER_MODEL: 'gemini-2.5-flash',
    });
    expect(classifier).toBeInstanceOf(GeminiTaxonomyClassifier);
    expect(classifier.providerName).toBe('gemini');
    expect(classifier.modelName).toBe('gemini-2.5-flash');

    expect(() =>
      getTaxonomyClassifier({
        CLASSIFIER_PROVIDER: 'gemini',
        GEMINI_API_KEY: '',
      }),
    ).toThrow(/GEMINI_API_KEY/);

    const fallbackMock = getTaxonomyClassifier({ CLASSIFIER_PROVIDER: 'mock' });
    expect(fallbackMock).toBeInstanceOf(MockTaxonomyClassifier);
  });

  describe('bootstrap idempotente de canonical_subjects durante classificacao', () => {
    let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
    let userId: string;

    beforeAll(async () => {
      handle = await createIsolatedTestDatabase();
      const [u] = await handle.db
        .insert(users)
        .values({ name: 'Bootstrap Tester', email: 'boot@example.com', role: 'USER' })
        .returning();
      userId = u!.id;
    });

    afterAll(async () => {
      await handle.close();
    });

    it('semeia canonical_subjects automaticamente quando o catalogo esta vazio', async () => {
      expect((await handle.db.select().from(canonicalSubjects)).length).toBe(0);

      const [job] = await handle.db
        .insert(processingJobs)
        .values({
          userId,
          status: 'CLASSIFYING',
          answerInputMode: 'MANUAL',
        })
        .returning();

      let receivedCatalogSize = 0;
      const outcome = await runBatchedClassification(
        handle.db,
        job!.id,
        {
          schema_version: '2.0',
          prompt_version: '2.0.1',
          exam: {
            title: 'Teste Bootstrap',
            board: 'FGV',
            evaluation_mode: 'SINGLE_CHOICE',
          },
          booklets: [],
          documents: [],
          materials: [],
          taxonomies: [],
          questions: [
            {
              n: 1,
              t: 'SINGLE_CHOICE',
              s: 'Sobre o princípio da legalidade na Administração Pública.',
              m: [],
              c: [],
              g: { status: 'VALID', value: 'A' },
              u: { status: 'ANSWERED', value: 'A' },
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
        },
        {
          providerName: 'spy',
          modelName: 'spy-model',
          classifyBatch: async (input) => {
            receivedCatalogSize = input.catalog.length;
            return {
              provider: 'spy',
              model: 'spy-model',
              items: [
                {
                  n: 1,
                  matched_node_id: input.catalog[0]!.id,
                  suggested_subject: null,
                  suggested_path: [],
                  confidence: 'HIGH',
                },
              ],
            };
          },
        },
      );

      expect(receivedCatalogSize).toBeGreaterThan(50);
      expect((await handle.db.select().from(canonicalSubjects)).length).toBe(9);
      expect(outcome.completed).toBe(true);
      expect(outcome.classifiedCount).toBe(1);
    });
  });
});
