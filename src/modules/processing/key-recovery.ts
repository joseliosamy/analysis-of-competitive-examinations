import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';
import { callGeminiWithRetry, type GeminiRetryCallback } from './gemini-client';

export interface RecoveredKeyItem {
  n: number;
  status: 'VALID' | 'FINAL' | 'PROVISIONAL' | 'VOID';
  value: string | null;
}

export interface KeyRecoveryResult {
  items: RecoveredKeyItem[];
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
  fallbackModelUsed?: string | null;
  retriesCount?: number;
  errorStatus?: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  warnings: string[];
  error?: string;
}

export interface KeyRecoveryProvider {
  recoverMissingKeys(input: {
    rawText: string;
    missingNumbers: number[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    versionType: 'FINAL' | 'PROVISIONAL';
    bookletHint?: string | null;
    availableBooklets?: string[];
    pdfBytes?: Buffer | null;
    mimeType?: string | null;
    fullReextract?: boolean;
    onRetry?: GeminiRetryCallback;
  }): Promise<KeyRecoveryResult>;
}

const keyRecoveryResponseSchema = z.object({
  items: z
    .array(
      z.object({
        n: z.number().int().positive(),
        answer: z.string().trim().min(1),
      }),
    )
    .default([]),
});

const KEY_RECOVERY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          answer: { type: 'STRING' },
        },
        required: ['n', 'answer'],
      },
    },
  },
  required: ['items'],
};

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? trimmed;
}

function normalizeRecoveredKeyAnswer(
  rawAnswer: string,
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
  versionType: 'FINAL' | 'PROVISIONAL',
): { status: 'VALID' | 'FINAL' | 'PROVISIONAL' | 'VOID'; value: string | null } | null {
  const token = rawAnswer.trim().toUpperCase();
  if (token === 'ANULADA' || token === 'ANULADO' || token === 'VOID' || token === 'X' || token === '*') {
    return { status: 'VOID', value: null };
  }

  if (evaluationMode === 'TRUE_FALSE') {
    if (token === 'C' || token === 'CERTO' || token === 'TRUE') {
      return { status: versionType, value: 'TRUE' };
    }
    if (token === 'E' || token === 'ERRADO' || token === 'FALSE') {
      return { status: versionType, value: 'FALSE' };
    }
    return null;
  }

  // SINGLE_CHOICE (A..E)
  if (/^[A-E]$/.test(token)) {
    return { status: versionType === 'FINAL' ? 'VALID' : 'PROVISIONAL', value: token };
  }
  return null;
}

export class GeminiKeyRecoveryProvider implements KeyRecoveryProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  async recoverMissingKeys(input: {
    rawText: string;
    missingNumbers: number[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    versionType: 'FINAL' | 'PROVISIONAL';
    bookletHint?: string | null;
    availableBooklets?: string[];
    pdfBytes?: Buffer | null;
    mimeType?: string | null;
    fullReextract?: boolean;
    onRetry?: GeminiRetryCallback;
  }): Promise<KeyRecoveryResult> {
    const allowedSet = new Set(input.missingNumbers);
    const validAnswersDesc =
      input.evaluationMode === 'SINGLE_CHOICE'
        ? '"A", "B", "C", "D", "E" ou "ANULADA"'
        : '"C", "E" ou "ANULADA"';

    const others = (input.availableBooklets ?? []).filter(
      (b) => b.trim().toUpperCase() !== (input.bookletHint ?? '').trim().toUpperCase(),
    );
    const multiBookletDirective =
      input.bookletHint && others.length > 0
        ? `O arquivo contém múltiplos gabaritos em colunas lado a lado. Leia VISUALMENTE e extraia APENAS as respostas da coluna '${input.bookletHint}' (ignorando completamente ${others.join(', ')}).`
        : input.bookletHint
          ? `Atencao: esta prova corresponde ao caderno/gabarito: "${input.bookletHint}". Caso o PDF possua varias colunas/cadernos, leia somente a coluna correspondente.`
          : '';

    const canInlinePdf =
      Boolean(input.pdfBytes) &&
      input.pdfBytes!.length > 0 &&
      input.pdfBytes!.length <= 3 * 1024 * 1024;

    const prompt = [
      'Voce e um leitor visual e textual de alta precisao para tabelas de gabarito oficial de concursos publicos brasileiros.',
      input.fullReextract
        ? `Extraia TODAS as respostas oficiais dos numeros: ${input.missingNumbers.join(', ')}.`
        : `Extraia APENAS as respostas oficiais dos seguintes numeros faltantes: ${input.missingNumbers.join(', ')}.`,
      multiBookletDirective,
      `Valores permitidos para answer: ${validAnswersDesc}.`,
      'Regras estritas:',
      '- Nao invente respostas. Leia com extrema atencao cada linha da tabela (1 a N) sem confundir colunas vizinhas.',
      '- Nao duplique numeros.',
      '- Para questoes anuladas (Anul, Anul., X, *, ANULADA, NULA), retorne answer: "ANULADA".',
      !canInlinePdf && input.rawText.trim()
        ? `\nTEXTO DO GABARITO OFICIAL:\n${input.rawText.slice(0, 35_000)}`
        : input.rawText.trim()
          ? `\nTEXTO AUXILIAR OCR (use o PDF visual em anexo como fonte principal de verdade):\n${input.rawText.slice(0, 12_000)}`
          : '',
    ]
      .filter(Boolean)
      .join('\n');

    const requestParts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (canInlinePdf) {
      requestParts.push({
        inlineData: {
          mimeType: input.mimeType || 'application/pdf',
          data: input.pdfBytes!.toString('base64'),
        },
      });
    }

    const res = await callGeminiWithRetry({
      apiKey: this.apiKey,
      model: this.model,
      operation: 'KEY_RECOVERY',
      payload: {
        contents: [{ role: 'user', parts: requestParts }],
        generationConfig: {
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: KEY_RECOVERY_RESPONSE_SCHEMA,
        },
      },
      onRetry: input.onRetry,
    });

    if (!res.ok || !res.body) {
      const msg = res.error ?? 'Gemini Key Recovery falhou.';
      return {
        items: [],
        inputTokens: null,
        outputTokens: null,
        model: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed,
        retriesCount: res.retriesCount,
        errorStatus: res.errorStatus,
        warnings: [msg],
        error: msg,
      };
    }

    const body = res.body;
    const inputTokens = res.inputTokens;
    const outputTokens = res.outputTokens;

    const finishReason = body.candidates?.[0]?.finishReason;
    const blockReason = body.promptFeedback?.blockReason;
    if (finishReason === 'RECITATION' || blockReason === 'RECITATION') {
      const msg = 'Resgate do gabarito bloqueado pelo filtro RECITATION da API Gemini.';
      return {
        items: [],
        inputTokens,
        outputTokens,
        model: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed,
        retriesCount: res.retriesCount,
        errorStatus: 'ERROR',
        warnings: [msg],
        error: msg,
      };
    }

    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      const msg = `Gemini Key Recovery retornou resposta vazia (finishReason=${finishReason ?? 'UNKNOWN'}).`;
      return {
        items: [],
        inputTokens,
        outputTokens,
        model: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed,
        retriesCount: res.retriesCount,
        errorStatus: 'ERROR',
        warnings: [msg],
        error: msg,
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripJsonFence(rawText));
    } catch {
      const msg = 'Gemini Key Recovery retornou JSON inválido.';
      return {
        items: [],
        inputTokens,
        outputTokens,
        model: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed,
        retriesCount: res.retriesCount,
        errorStatus: 'ERROR',
        warnings: [msg],
        error: msg,
      };
    }

    const validated = keyRecoveryResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      const msg = 'Gemini Key Recovery fora do schema esperado.';
      return {
        items: [],
        inputTokens,
        outputTokens,
        model: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed,
        retriesCount: res.retriesCount,
        errorStatus: 'ERROR',
        warnings: [msg],
        error: msg,
      };
    }

    const seen = new Set<number>();
    const items: RecoveredKeyItem[] = [];
    for (const row of validated.data.items) {
      if (!allowedSet.has(row.n) || seen.has(row.n)) continue;
      const norm = normalizeRecoveredKeyAnswer(row.answer, input.evaluationMode, input.versionType);
      if (!norm) continue;
      seen.add(row.n);
      items.push({ n: row.n, status: norm.status, value: norm.value });
    }
    items.sort((a, b) => a.n - b.n);

    return {
      items,
      inputTokens,
      outputTokens,
      model: res.modelUsed,
      fallbackModelUsed: res.fallbackModelUsed,
      retriesCount: res.retriesCount,
      errorStatus: 'SUCCESS',
      warnings: [],
    };
  }
}

export function createGeminiKeyRecoveryProvider(
  source: Record<string, string | undefined> = process.env,
): KeyRecoveryProvider | null {
  const env = parseServerEnv(source);
  if (env.CLASSIFIER_PROVIDER?.trim().toLowerCase() !== 'gemini') {
    return null;
  }
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GeminiKeyRecoveryProvider({
    apiKey,
    model: env.GEMINI_CLASSIFIER_MODEL ?? DEFAULT_GEMINI_CLASSIFIER_MODEL,
  });
}
