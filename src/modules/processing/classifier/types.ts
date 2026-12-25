import { z } from 'zod';
import type { CanonicalCatalogNode } from '@/server/db/seeds/canonical-taxonomy';

export const classificationConfidenceSchema = z.enum(['HIGH', 'MEDIUM', 'LOW']);
export type ClassificationConfidence = z.infer<typeof classificationConfidenceSchema>;

export const classifiedItemSchema = z.object({
  n: z.number().int().positive(),
  matched_node_id: z.string().trim().min(1).nullable(),
  suggested_subject: z.string().trim().min(1).nullable(),
  suggested_path: z.array(z.string().trim().min(1)).default([]),
  confidence: classificationConfidenceSchema,
});

export const batchClassificationResponseSchema = z.object({
  items: z.array(classifiedItemSchema),
});

export type ClassifiedItemOutput = z.infer<typeof classifiedItemSchema>;

/**
 * Payload ESTRITAMENTE higienizado enviado ao classificador de IA.
 * REGRA DE PRIVACIDADE: jamais inclui u, g, folha de respostas, nome, email, CPF ou user_id.
 */
export interface ClassificationQuestionInput {
  n: number;
  s: string;
  materials: string[];
}

export interface BatchClassificationInput {
  catalog: CanonicalCatalogNode[];
  questions: ClassificationQuestionInput[];
}

export interface BatchClassificationResult {
  items: ClassifiedItemOutput[];
  provider: string;
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export class ClassifierRateLimitError extends Error {
  readonly statusCode: number;
  readonly retryAfterMs: number | null;

  constructor(message: string, statusCode = 429, retryAfterMs: number | null = null) {
    super(message);
    this.name = 'ClassifierRateLimitError';
    this.statusCode = statusCode;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface TaxonomyClassifier {
  readonly providerName: string;
  readonly modelName: string;
  classifyBatch(input: BatchClassificationInput): Promise<BatchClassificationResult>;
}
