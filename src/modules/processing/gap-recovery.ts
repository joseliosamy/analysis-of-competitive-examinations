import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import type { GapWindowJson } from '@/server/db/schema/processing';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';

export interface RecoveredQuestion {
  n: number;
  questionType: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  statement: string;
  alternatives: Array<[string, string | null]> | null;
  sharedMaterialHint: string | null;
  recoveredByAi: true;
}

export interface GapRecoveryBatchResult {
  questions: RecoveredQuestion[];
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
  warnings: string[];
}

export interface GapRecoveryProvider {
  recoverGapBatch(input: {
    missingNumbers: number[];
    windows: GapWindowJson[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  }): Promise<GapRecoveryBatchResult>;
}

const gapRecoveryResponseSchema = z.object({
  questions: z
    .array(
      z.object({
        n: z.number().int().positive(),
        stem: z.string().trim().min(1),
        options: z
          .array(
            z.object({
              key: z.string().trim().min(1),
              text: z.string(),
            }),
          )
          .default([]),
        shared_material_hint: z.string().nullable().optional(),
      }),
    )
    .default([]),
});

const GAP_RECOVERY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          stem: { type: 'STRING' },
          options: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                key: { type: 'STRING' },
                text: { type: 'STRING' },
              },
              required: ['key', 'text'],
            },
          },
          shared_material_hint: { type: 'STRING', nullable: true },
        },
        required: ['n', 'stem', 'options'],
      },
    },
  },
  required: ['questions'],
};

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? trimmed;
}

export function groupGapWindowsIntoBatches(
  windows: GapWindowJson[],
  maxMissingPerBatch = 5,
): Array<{ missingNumbers: number[]; windows: GapWindowJson[] }> {
  const batches: Array<{ missingNumbers: number[]; windows: GapWindowJson[] }> = [];
  let curMissing: number[] = [];
  let curWindows: GapWindowJson[] = [];

  for (const w of windows) {
    if (w.missing_numbers.length === 0 || !w.text_window.trim()) continue;
    if (curWindows.length > 0 && curMissing.length + w.missing_numbers.length > maxMissingPerBatch) {
      batches.push({ missingNumbers: curMissing, windows: curWindows });
      curMissing = [];
      curWindows = [];
    }
    curWindows.push(w);
    curMissing.push(...w.missing_numbers);
  }

  if (curWindows.length > 0) {
    batches.push({ missingNumbers: curMissing, windows: curWindows });
  }
  return batches;
}

export class GeminiGapRecoveryProvider implements GapRecoveryProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  async recoverGapBatch(input: {
    missingNumbers: number[];
    windows: GapWindowJson[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  }): Promise<GapRecoveryBatchResult> {
    const allowedSet = new Set(input.missingNumbers);
    const prompt = [
      'Voce e um extrator cirurgico de questoes de concursos publicos brasileiros.',
      `Extraia APENAS as questoes dos seguintes numeros faltantes: ${input.missingNumbers.join(', ')}.`,
      `Modo esperado da prova: ${input.evaluationMode === 'SINGLE_CHOICE' ? 'multipla escolha (options com key A..E)' : 'Certo/Errado (options vazio [])'}.`,
      'Regras estritas:',
      '- Extraia SOMENTE os numeros listados acima usando os trechos de texto fornecidos.',
      '- NUNCA invente ou resuma enunciados; se o texto da questao nao estiver presente no trecho, NAO inclua esse numero.',
      '- Preserve o texto fiel em stem e options.',
      '- Se houver referencia a texto base compartilhado, preencha shared_material_hint.',
      '',
      'TRECHOS DE TEXTO:',
      ...input.windows.map(
        (w, i) =>
          `--- Trecho ${i + 1} (faltando: ${w.missing_numbers.join(', ')}) ---\n${w.text_window}`,
      ),
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: GAP_RECOVERY_RESPONSE_SCHEMA,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        questions: [],
        inputTokens: null,
        outputTokens: null,
        model: this.model,
        warnings: [`Gemini Gap Recovery HTTP ${response.status}: ${errText.slice(0, 200)}`],
      };
    }

    const body = (await response.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
      promptFeedback?: { blockReason?: string };
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
      };
    };

    const inputTokens =
      typeof body.usageMetadata?.promptTokenCount === 'number'
        ? body.usageMetadata.promptTokenCount
        : null;
    const outputTokens =
      typeof body.usageMetadata?.candidatesTokenCount === 'number'
        ? body.usageMetadata.candidatesTokenCount
        : null;

    const finishReason = body.candidates?.[0]?.finishReason;
    const blockReason = body.promptFeedback?.blockReason;
    if (finishReason === 'RECITATION' || blockReason === 'RECITATION') {
      return {
        questions: [],
        inputTokens,
        outputTokens,
        model: this.model,
        warnings: [
          `Lote [${input.missingNumbers.join(', ')}] bloqueado pelo filtro RECITATION da API Gemini.`,
        ],
      };
    }

    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      return {
        questions: [],
        inputTokens,
        outputTokens,
        model: this.model,
        warnings: [
          `Gemini Gap Recovery retornou resposta vazia para [${input.missingNumbers.join(', ')}] (finishReason=${finishReason ?? 'UNKNOWN'}).`,
        ],
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripJsonFence(rawText));
    } catch {
      return {
        questions: [],
        inputTokens,
        outputTokens,
        model: this.model,
        warnings: [`Gemini Gap Recovery retornou JSON inválido para [${input.missingNumbers.join(', ')}].`],
      };
    }

    const validated = gapRecoveryResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        questions: [],
        inputTokens,
        outputTokens,
        model: this.model,
        warnings: [`Gemini Gap Recovery fora do schema esperado para [${input.missingNumbers.join(', ')}].`],
      };
    }

    const questions: RecoveredQuestion[] = validated.data.questions
      .filter((q) => allowedSet.has(q.n))
      .map((q) => ({
        n: q.n,
        questionType: input.evaluationMode,
        statement: q.stem,
        alternatives:
          q.options.length > 0
            ? (q.options.map((o) => [o.key.trim().toUpperCase(), o.text]) as Array<
                [string, string | null]
              >)
            : null,
        sharedMaterialHint: q.shared_material_hint ?? null,
        recoveredByAi: true as const,
      }));

    return {
      questions,
      inputTokens,
      outputTokens,
      model: this.model,
      warnings: [],
    };
  }
}

export function createGeminiGapRecoveryProvider(
  source: Record<string, string | undefined> = process.env,
): GapRecoveryProvider | null {
  const env = parseServerEnv(source);
  if (env.CLASSIFIER_PROVIDER?.trim().toLowerCase() !== 'gemini') {
    return null;
  }
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GeminiGapRecoveryProvider({
    apiKey,
    model: env.GEMINI_CLASSIFIER_MODEL ?? DEFAULT_GEMINI_CLASSIFIER_MODEL,
  });
}
