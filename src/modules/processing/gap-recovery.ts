import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import type { GapWindowJson } from '@/server/db/schema/processing';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';
import { callGeminiWithRetry, type GeminiRetryCallback } from './gemini-client';

export interface RecoveredQuestion {
  n: number;
  questionType: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  statement: string;
  alternatives: Array<[string, string | null]> | null;
  sharedMaterialHint: string | null;
  cleanedPreviousStem?: string | null;
  recoveredByAi: true;
}

export interface GapRecoveryBatchResult {
  questions: RecoveredQuestion[];
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
  fallbackModelUsed?: string | null;
  retriesCount?: number;
  errorStatus?: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  warnings: string[];
  error?: string;
}

export interface GapRecoveryProvider {
  recoverGapBatch(input: {
    missingNumbers: number[];
    windows: GapWindowJson[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    onRetry?: GeminiRetryCallback;
  }): Promise<GapRecoveryBatchResult>;
}

function normalizeEvidence(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/(\p{L})-\s*\n\s*(?=\p{L})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const numberedOcrLine = /^\s*(?:quest[ãa]o\s+)?(\d{1,3})(?:[.):–-]\s*|\s+|$)(?!\d)(.*)$/i;

export function findGapExcerpt(questionNumber: number, windows: GapWindowJson[]): string | null {
  for (const window of windows) {
    if (!window.missing_numbers.includes(questionNumber)) continue;
    const line = window.text_window.split(/\r?\n/).find((value) => {
      const header = numberedOcrLine.exec(value);
      return header && Number(header[1]) === questionNumber && (header[2]?.trim().length ?? 0) > 0;
    });
    if (line) return line.trim().slice(0, 280);
  }
  return null;
}

/** A resposta precisa reproduzir um bloco numerado da fonte, com alternativas em ordem. */
export function verifyGapRecovery(
  question: RecoveredQuestion,
  windows: GapWindowJson[],
  mode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
  optionKeys: string[],
): { pages: number[] } | null {
  if (question.questionType !== mode) return null;
  const stem = normalizeEvidence(question.statement);
  if (!stem) return null;

  const alternatives = question.alternatives ?? [];
  if (mode === 'SINGLE_CHOICE') {
    if (
      optionKeys.length < 2 ||
      alternatives.length !== optionKeys.length ||
      alternatives.some(([key, value], i) => key !== optionKeys[i] || !normalizeEvidence(value ?? ''))
    ) return null;
  } else if (alternatives.length > 0) {
    return null;
  }
  const expected = [stem, ...alternatives.map(([key, value]) => normalizeEvidence(`${key} ${value ?? ''}`))].join(' ');

  for (const window of windows) {
    if (!window.missing_numbers.includes(question.n)) continue;
    const lines = window.text_window.split(/\r?\n/);
    let page: number | undefined;
    for (const [index, line] of lines.entries()) {
      const pageMarker = /^--- PÁGINA (\d+) ---$/.exec(line.trim());
      if (pageMarker) page = Number(pageMarker[1]);
      const header = numberedOcrLine.exec(line);
      if (!header || Number(header[1]) !== question.n) continue;
      const body = [header[2] ?? ''];
      for (const next of lines.slice(index + 1)) {
        if (/^--- PÁGINA \d+ ---$/.test(next.trim())) break;
        const nextHeader = /^\s*(?:quest[ãa]o\s+)?(\d{1,3})[.):–-](?!\d)/i.exec(next);
        const number = Number(nextHeader?.[1]);
        if (number > question.n && number <= question.n + 5) break;
        body.push(next);
      }
      const source = body
        .join('\n')
        .replace(/(^|\n)[ \t]*(?:\([ \t]*([A-E])[ \t]*\)|([A-E])[).:])[ \t]*/g, '$1$2$3 ');
      if (normalizeEvidence(source) === expected) {
        return { pages: page ? [page] : (window.pages?.length === 1 ? window.pages : []) };
      }
    }
  }
  return null;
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
        cleaned_previous_stem: z.string().nullable().optional(),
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
          cleaned_previous_stem: { type: 'STRING', nullable: true },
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
  let curChars = 0;

  for (const w of windows) {
    if (w.missing_numbers.length === 0 || !w.text_window.trim()) continue;
    const len = w.text_window.length;
    if (
      curWindows.length > 0 &&
      (curMissing.length + w.missing_numbers.length > maxMissingPerBatch || curChars + len > 12_000)
    ) {
      batches.push({ missingNumbers: curMissing, windows: curWindows });
      curMissing = [];
      curWindows = [];
      curChars = 0;
    }
    curWindows.push(w);
    curMissing.push(...w.missing_numbers);
    curChars += len;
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
    onRetry?: GeminiRetryCallback;
  }): Promise<GapRecoveryBatchResult> {
    const allowedSet = new Set(input.missingNumbers);
    const prompt = [
      'Voce e um extrator cirurgico de questoes de concursos publicos brasileiros a partir de texto OCR de pagina(s) inteira(s).',
      `Extraia APENAS as questoes dos seguintes numeros faltantes: ${input.missingNumbers.join(', ')}.`,
      `Modo esperado da prova: ${input.evaluationMode === 'SINGLE_CHOICE' ? 'multipla escolha (options com key A..E em ordem A, B, C, D, E)' : 'Certo/Errado (options vazio [])'}.`,
      'Regras estritas:',
      '- Extraia SOMENTE os numeros listados acima a partir do texto completo da(s) pagina(s) fornecida(s).',
      '- O texto pode vir de layout de 2 colunas embaralhadas pelo OCR: separe corretamente cada questao mesmo quando:',
      '  1) O OCR omitiu o ponto/parentese apos o numero (ex.: "30 Com relacao a expectativa...").',
      '  2) As alternativas vieram na mesma linha ou fora de ordem (ex.: "(A) ... (C) ... (B) ... (D) ...").',
      '  3) A questao faltante ficou colada no final da questao anterior. Retorne somente o texto da questao solicitada.',
      '- NUNCA invente ou resuma enunciados; se o texto da questao nao estiver presente na pagina, NAO inclua esse numero.',
      '- Preserve o texto fiel em stem e options.',
      '- Se houver referencia a texto base compartilhado, preencha shared_material_hint.',
      '',
      'TEXTO DA(S) PAGINA(S):',
      ...input.windows.map(
        (w, i) =>
          `--- Janela ${i + 1} (faltando: ${w.missing_numbers.join(', ')}) ---\n${w.text_window}`,
      ),
    ].join('\n');

    const res = await callGeminiWithRetry({
      apiKey: this.apiKey,
      model: this.model,
      operation: 'GAP_RECOVERY',
      payload: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: GAP_RECOVERY_RESPONSE_SCHEMA,
        },
      },
      onRetry: input.onRetry,
    });

    if (!res.ok || !res.body) {
      const msg = res.error ?? 'Gemini Gap Recovery falhou.';
      return {
        questions: [],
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
      const msg = `Lote [${input.missingNumbers.join(', ')}] bloqueado pelo filtro RECITATION da API Gemini.`;
      return {
        questions: [],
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
      const msg = `Gemini Gap Recovery retornou resposta vazia para [${input.missingNumbers.join(', ')}] (finishReason=${finishReason ?? 'UNKNOWN'}).`;
      return {
        questions: [],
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
      const msg = `Gemini Gap Recovery retornou JSON inválido para [${input.missingNumbers.join(', ')}].`;
      return {
        questions: [],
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

    const validated = gapRecoveryResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      const msg = `Gemini Gap Recovery fora do schema esperado para [${input.missingNumbers.join(', ')}].`;
      return {
        questions: [],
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
        cleanedPreviousStem: q.cleaned_previous_stem ?? null,
        recoveredByAi: true as const,
      }));

    return {
      questions,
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
