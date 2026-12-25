import 'server-only';
import { serializeCatalogForPrompt } from '@/server/db/seeds/canonical-taxonomy';
import { callGeminiWithRetry } from '../gemini-client';
import {
  type BatchClassificationInput,
  type BatchClassificationResult,
  batchClassificationResponseSchema,
  ClassifierRateLimitError,
  type TaxonomyClassifier,
} from './types';

export const DEFAULT_GEMINI_CLASSIFIER_MODEL = 'gemini-3.5-flash-lite';

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          matched_node_id: { type: 'STRING', nullable: true },
          suggested_subject: { type: 'STRING', nullable: true },
          suggested_path: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          confidence: {
            type: 'STRING',
            enum: ['HIGH', 'MEDIUM', 'LOW'],
          },
        },
        required: ['n', 'matched_node_id', 'suggested_subject', 'suggested_path', 'confidence'],
      },
    },
  },
  required: ['items'],
};

export class GeminiTaxonomyClassifier implements TaxonomyClassifier {
  readonly providerName = 'gemini';
  readonly modelName: string;
  private readonly apiKey: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.modelName = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  async classifyBatch(input: BatchClassificationInput): Promise<BatchClassificationResult> {
    const catalogText = serializeCatalogForPrompt(input.catalog);
    const questionsPayload = input.questions.map((q) => ({
      n: q.n,
      s: q.s,
      ...(q.materials.length > 0 ? { m: q.materials } : {}),
    }));

    const prompt = [
      'Voce e um classificador taxonomico de questoes de concursos publicos brasileiros.',
      'Classifique cada questao usando EXCLUSIVAMENTE os IDs exatos do catalogo abaixo.',
      'Regras:',
      '- NUNCA reescreva, resuma ou altere os enunciados.',
      '- Prefira sempre o no mais especifico do catalogo em matched_node_id.',
      '- Quando matched_node_id for preenchido, defina suggested_subject=null e suggested_path=[].',
      '- Apenas se nenhum no do catalogo atender, use matched_node_id=null e preencha suggested_subject e suggested_path.',
      '- Informe confidence: HIGH, MEDIUM ou LOW.',
      '',
      'CATALOGO CANONICO (id | Materia > Assunto > Subassunto):',
      catalogText,
      '',
      'QUESTOES PARA CLASSIFICAR:',
      JSON.stringify(questionsPayload),
    ].join('\n');

    const res = await callGeminiWithRetry({
      apiKey: this.apiKey,
      model: this.modelName,
      operation: 'CLASSIFY_BATCH',
      payload: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      },
    });

    if (!res.ok || !res.body) {
      if (res.status === 429 || res.status === 503 || res.status === 500 || res.status === 502 || res.status === 504) {
        throw new ClassifierRateLimitError(
          res.error ?? `Gemini API retornou ${res.status} (limite ou falha transitoria).`,
          res.status,
          res.retryAfterMs,
        );
      }
      throw new Error(res.error ?? `Gemini API erro ${res.status}.`);
    }

    const body = res.body;
    const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawText.trim()) {
      throw new Error('Gemini API retornou resposta vazia.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error('Gemini API retornou JSON invalido.');
    }

    const validated = batchClassificationResponseSchema.parse(parsedJson);
    return {
      items: validated.items,
      provider: this.providerName,
      model: res.modelUsed,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  }
}
