import 'server-only';
import { serializeCatalogForPrompt } from '@/server/db/seeds/canonical-taxonomy';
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

function parseRetryAfterHeader(raw: string | null): number | null {
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? delta : null;
  }
  return null;
}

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

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelName)}:generateContent`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      }),
    });

    if (response.status === 429 || response.status === 503 || response.status === 500) {
      const retryAfterMs = parseRetryAfterHeader(response.headers.get('retry-after'));
      throw new ClassifierRateLimitError(
        `Gemini API retornou ${response.status} (limite ou falha transitoria).`,
        response.status,
        retryAfterMs,
      );
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Gemini API erro ${response.status}: ${errText.slice(0, 300)}`);
    }

    const body = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
      };
    };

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
      model: this.modelName,
      inputTokens:
        typeof body.usageMetadata?.promptTokenCount === 'number'
          ? body.usageMetadata.promptTokenCount
          : null,
      outputTokens:
        typeof body.usageMetadata?.candidatesTokenCount === 'number'
          ? body.usageMetadata.candidatesTokenCount
          : null,
    };
  }
}
