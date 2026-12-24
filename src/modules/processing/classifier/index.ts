import 'server-only';
import { parseServerEnv } from '@/server/env';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL, GeminiTaxonomyClassifier } from './gemini-classifier';
import { MockTaxonomyClassifier } from './mock-classifier';
import type { TaxonomyClassifier } from './types';

export * from './types';
export { DEFAULT_GEMINI_CLASSIFIER_MODEL, GeminiTaxonomyClassifier } from './gemini-classifier';
export { MockTaxonomyClassifier } from './mock-classifier';

export function getTaxonomyClassifier(
  source: Record<string, string | undefined> = process.env,
): TaxonomyClassifier {
  const env = parseServerEnv(source);
  if (env.CLASSIFIER_PROVIDER === 'gemini' && env.GEMINI_API_KEY) {
    return new GeminiTaxonomyClassifier({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_CLASSIFIER_MODEL ?? DEFAULT_GEMINI_CLASSIFIER_MODEL,
    });
  }
  return new MockTaxonomyClassifier();
}

export function getClassifierBatchSize(
  source: Record<string, string | undefined> = process.env,
): number {
  const env = parseServerEnv(source);
  return env.CLASSIFIER_BATCH_SIZE ?? 15;
}
