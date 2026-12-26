import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';
import { callGeminiWithRetry, type GeminiRetryCallback } from './gemini-client';

export const KEY_RECOVERY_BATCH_SIZE = 40;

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
  modeUsed?: 'VISUAL' | 'TEXT' | 'MIXED';
  errorStatus?: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  warnings: string[];
  error?: string;
}

export interface KeyRecoveryInput {
  rawText: string;
  missingNumbers: number[];
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  versionType: 'FINAL' | 'PROVISIONAL';
  bookletHint?: string | null;
  positionHint?: string | null;
  boardHint?: string | null;
  availableBooklets?: string[];
  pdfBytes?: Buffer | null;
  mimeType?: string | null;
  fullReextract?: boolean;
  preferTextOnly?: boolean;
  onRetry?: GeminiRetryCallback;
}

export interface KeyRecoveryProvider {
  recoverMissingKeys(input: KeyRecoveryInput): Promise<KeyRecoveryResult>;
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

function chunkNumbers(numbers: number[], size: number): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < numbers.length; i += size) {
    chunks.push(numbers.slice(i, i + size));
  }
  return chunks;
}

function normalizeRecoveredKeyAnswer(
  rawAnswer: string,
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
  versionType: 'FINAL' | 'PROVISIONAL',
): { status: 'VALID' | 'FINAL' | 'PROVISIONAL' | 'VOID'; value: string | null } | null {
  const token = rawAnswer.trim().toUpperCase();
  if (
    token === 'ANULADA' ||
    token === 'ANULADO' ||
    token === 'ANUL' ||
    token === 'ANUL.' ||
    token === 'NULA' ||
    token === 'VOID' ||
    token === 'X' ||
    token === '*'
  ) {
    return { status: 'VOID', value: null };
  }

  if (evaluationMode === 'TRUE_FALSE') {
    if (token === 'C' || token === 'CERTO' || token === 'TRUE' || token === 'V') {
      return { status: versionType, value: 'TRUE' };
    }
    if (token === 'E' || token === 'ERRADO' || token === 'FALSE' || token === 'F') {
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

interface SingleBatchOutcome {
  items: RecoveredKeyItem[];
  inputTokens: number;
  outputTokens: number;
  modelUsed: string;
  fallbackModelUsed: string | null;
  retriesCount: number;
  mode: 'VISUAL' | 'TEXT';
  isRecitationOrEmptyOrJson: boolean;
  errorStatus: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  error?: string;
}

export class GeminiKeyRecoveryProvider implements KeyRecoveryProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  private async runSingleBatch(
    input: KeyRecoveryInput,
    targetNumbers: number[],
    useVisualPdf: boolean,
  ): Promise<SingleBatchOutcome> {
    const allowedSet = new Set(targetNumbers);
    const validAnswersDesc =
      input.evaluationMode === 'SINGLE_CHOICE'
        ? '"A", "B", "C", "D", "E" ou "ANULADA"'
        : '"C", "E" ou "ANULADA"';

    const others = (input.availableBooklets ?? []).filter(
      (b) => b.trim().toUpperCase() !== (input.bookletHint ?? '').trim().toUpperCase(),
    );
    const multiBookletDirective =
      input.bookletHint && others.length > 0
        ? `O arquivo contém múltiplos gabaritos em colunas lado a lado. Leia e extraia APENAS as respostas da coluna '${input.bookletHint}' (ignorando completamente ${others.join(', ')}).`
        : input.bookletHint
          ? `Atenção: esta prova corresponde ao caderno/gabarito: "${input.bookletHint}". Caso o PDF possua várias colunas/cadernos, leia somente a coluna correspondente.`
          : '';

    const boardDirective = input.boardHint ? `Banca organizadora: ${input.boardHint}.` : '';
    const positionDirective = input.positionHint
      ? `Cargo da prova: "${input.positionHint}". Caso o gabarito contenha mais de um cargo, isole EXCLUSIVAMENTE a tabela deste cargo.`
      : '';

    const prompt = [
      'Você é um leitor visual e textual de alta precisão para tabelas de gabarito oficial de concursos públicos brasileiros.',
      input.fullReextract
        ? `Extraia as respostas oficiais dos números: ${targetNumbers.join(', ')}.`
        : `Extraia APENAS as respostas oficiais dos seguintes números faltantes: ${targetNumbers.join(', ')}.`,
      boardDirective,
      positionDirective,
      multiBookletDirective,
      `Valores permitidos para answer: ${validAnswersDesc}.`,
      'Regras estritas:',
      '- Não invente respostas. Leia com extrema atenção cada par (número, resposta) sem confundir colunas ou cargos vizinhos.',
      '- Não duplique números.',
      '- Para questões anuladas (Anul, Anul., X, *, ANULADA, NULA), retorne answer: "ANULADA".',
      !useVisualPdf && input.rawText.trim()
        ? `\nTEXTO DO GABARITO OFICIAL:\n${input.rawText.slice(0, 35_000)}`
        : input.rawText.trim()
          ? `\nTEXTO AUXILIAR OCR (use o PDF visual em anexo como fonte principal de verdade):\n${input.rawText.slice(0, 12_000)}`
          : '',
    ]
      .filter(Boolean)
      .join('\n');

    const requestParts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (useVisualPdf && input.pdfBytes && input.pdfBytes.length > 0) {
      requestParts.push({
        inlineData: {
          mimeType: input.mimeType || 'application/pdf',
          data: input.pdfBytes.toString('base64'),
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
          maxOutputTokens: 4096,
          responseMimeType: 'application/json',
          responseSchema: KEY_RECOVERY_RESPONSE_SCHEMA,
        },
      },
      onRetry: input.onRetry,
    });

    if (!res.ok || !res.body) {
      return {
        items: [],
        inputTokens: 0,
        outputTokens: 0,
        modelUsed: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed ?? null,
        retriesCount: res.retriesCount ?? 0,
        mode: useVisualPdf ? 'VISUAL' : 'TEXT',
        isRecitationOrEmptyOrJson: false,
        errorStatus: res.errorStatus ?? 'ERROR',
        error: res.error ?? 'Gemini Key Recovery falhou.',
      };
    }

    const body = res.body;
    const inputTokens = res.inputTokens ?? 0;
    const outputTokens = res.outputTokens ?? 0;

    const finishReason = body.candidates?.[0]?.finishReason;
    const blockReason = body.promptFeedback?.blockReason;
    if (finishReason === 'RECITATION' || blockReason === 'RECITATION') {
      return {
        items: [],
        inputTokens,
        outputTokens,
        modelUsed: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed ?? null,
        retriesCount: res.retriesCount ?? 0,
        mode: useVisualPdf ? 'VISUAL' : 'TEXT',
        isRecitationOrEmptyOrJson: true,
        errorStatus: 'ERROR',
        error: 'Resgate do gabarito bloqueado pelo filtro RECITATION da API Gemini.',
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
        items: [],
        inputTokens,
        outputTokens,
        modelUsed: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed ?? null,
        retriesCount: res.retriesCount ?? 0,
        mode: useVisualPdf ? 'VISUAL' : 'TEXT',
        isRecitationOrEmptyOrJson: true,
        errorStatus: 'ERROR',
        error: `Gemini Key Recovery retornou resposta vazia (finishReason=${finishReason ?? 'UNKNOWN'}).`,
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripJsonFence(rawText));
    } catch {
      return {
        items: [],
        inputTokens,
        outputTokens,
        modelUsed: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed ?? null,
        retriesCount: res.retriesCount ?? 0,
        mode: useVisualPdf ? 'VISUAL' : 'TEXT',
        isRecitationOrEmptyOrJson: true,
        errorStatus: 'ERROR',
        error: 'Gemini Key Recovery retornou JSON inválido.',
      };
    }

    const validated = keyRecoveryResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        items: [],
        inputTokens,
        outputTokens,
        modelUsed: res.modelUsed,
        fallbackModelUsed: res.fallbackModelUsed ?? null,
        retriesCount: res.retriesCount ?? 0,
        mode: useVisualPdf ? 'VISUAL' : 'TEXT',
        isRecitationOrEmptyOrJson: true,
        errorStatus: 'ERROR',
        error: 'Gemini Key Recovery fora do schema esperado.',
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

    return {
      items,
      inputTokens,
      outputTokens,
      modelUsed: res.modelUsed,
      fallbackModelUsed: res.fallbackModelUsed ?? null,
      retriesCount: res.retriesCount ?? 0,
      mode: useVisualPdf ? 'VISUAL' : 'TEXT',
      isRecitationOrEmptyOrJson: false,
      errorStatus: 'SUCCESS',
    };
  }

  async recoverMissingKeys(input: KeyRecoveryInput): Promise<KeyRecoveryResult> {
    const uniqueTargets = Array.from(new Set(input.missingNumbers)).sort((a, b) => a - b);
    if (uniqueTargets.length === 0) {
      return {
        items: [],
        inputTokens: null,
        outputTokens: null,
        model: this.model,
        errorStatus: 'SUCCESS',
        warnings: [],
      };
    }

    const canInlinePdf =
      !input.preferTextOnly &&
      Boolean(input.pdfBytes) &&
      input.pdfBytes!.length > 0 &&
      input.pdfBytes!.length <= 3 * 1024 * 1024;
    const hasRawText = input.rawText.trim().length > 0;

    const merged = new Map<number, RecoveredKeyItem>();
    const warnings: string[] = [];
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let hasTokens = false;
    let totalRetries = 0;
    let lastModelUsed = this.model;
    let fallbackModelUsed: string | null = null;
    let usedVisual = false;
    let usedText = false;
    let lastError: string | undefined;
    let lastErrorStatus: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR' = 'SUCCESS';

    const processNumbers = async (nums: number[]) => {
      const batches = chunkNumbers(nums, KEY_RECOVERY_BATCH_SIZE);
      for (const batch of batches) {
        let outcome = await this.runSingleBatch(input, batch, canInlinePdf);
        totalInputTokens += outcome.inputTokens;
        totalOutputTokens += outcome.outputTokens;
        if (outcome.inputTokens > 0 || outcome.outputTokens > 0) hasTokens = true;
        totalRetries += outcome.retriesCount;
        lastModelUsed = outcome.modelUsed;
        if (outcome.fallbackModelUsed) fallbackModelUsed = outcome.fallbackModelUsed;
        if (outcome.mode === 'VISUAL') usedVisual = true;
        else usedText = true;

        // Fallback automatico anti-RECITATION / resposta vazia / JSON invalido (Visual -> Texto)
        if (canInlinePdf && hasRawText && outcome.isRecitationOrEmptyOrJson) {
          warnings.push(
            `Leitura visual do gabarito falhou para lote [${batch[0]}–${batch[batch.length - 1]}] (${outcome.error ?? 'resposta inválida'}); tentando automaticamente em modo texto.`,
          );
          const textOutcome = await this.runSingleBatch(input, batch, false);
          totalInputTokens += textOutcome.inputTokens;
          totalOutputTokens += textOutcome.outputTokens;
          if (textOutcome.inputTokens > 0 || textOutcome.outputTokens > 0) hasTokens = true;
          totalRetries += textOutcome.retriesCount;
          lastModelUsed = textOutcome.modelUsed;
          if (textOutcome.fallbackModelUsed) fallbackModelUsed = textOutcome.fallbackModelUsed;
          usedText = true;
          outcome = textOutcome;
        }

        if (outcome.error) {
          lastError = outcome.error;
          lastErrorStatus = outcome.errorStatus;
          warnings.push(outcome.error);
        }

        for (const item of outcome.items) {
          if (!merged.has(item.n)) {
            merged.set(item.n, item);
          }
        }
      }
    };

    // 1a passada em lotes de ate 40 itens
    await processNumbers(uniqueTargets);

    // 2a passada focada apenas nos numeros remanescentes (quando houve progresso parcial)
    const remaining = uniqueTargets.filter((n) => !merged.has(n));
    if (remaining.length > 0 && remaining.length < uniqueTargets.length) {
      await processNumbers(remaining);
    }

    const items = Array.from(merged.values()).sort((a, b) => a.n - b.n);
    const modeUsed: 'VISUAL' | 'TEXT' | 'MIXED' =
      usedVisual && usedText ? 'MIXED' : usedVisual ? 'VISUAL' : 'TEXT';

    return {
      items,
      inputTokens: hasTokens ? totalInputTokens : null,
      outputTokens: hasTokens ? totalOutputTokens : null,
      model: lastModelUsed,
      fallbackModelUsed,
      retriesCount: totalRetries,
      modeUsed,
      errorStatus: items.length > 0 ? 'SUCCESS' : lastErrorStatus,
      warnings,
      ...(items.length === 0 && lastError ? { error: lastError } : {}),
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
