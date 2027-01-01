import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';
import { callGeminiWithRetry, type GeminiRetryCallback } from './gemini-client';

export interface RecoveredAnswerItem {
  n: number;
  status: 'ANSWERED' | 'BLANK';
  value: string | null;
}

export interface AnswersRecoveryResult {
  items: RecoveredAnswerItem[];
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
  fallbackModelUsed?: string | null;
  retriesCount?: number;
  errorStatus?: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  warnings: string[];
  error?: string;
}

export interface AnswersRecoveryProvider {
  recoverAnswers(input: {
    expectedTotal: number;
    targetNumbers: number[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    ocrText?: string | null;
    imageBytes?: Buffer | null;
    mimeType?: string | null;
    /** Decisão 27: somente recortes sanitizados (sem dados pessoais) podem ser enviados. */
    isSanitizedCrop?: boolean;
    onRetry?: GeminiRetryCallback;
  }): Promise<AnswersRecoveryResult>;
}

const PII_LINE_RE =
  /(?:^|\n)[^\n]*(?:\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b[\w.+-]+@[\w-]+\.[\w.-]+\b|\b(?:NOME|CANDIDATO|INSCRICAO|INSCRIÇÃO|CPF|RG|ASSINATURA|DOCUMENTO|IDENTIDADE)\b)[^\n]*/gi;

export function sanitizeAnswersOcrText(rawText: string | null | undefined): string {
  if (!rawText) return '';
  const stripped = rawText.replace(PII_LINE_RE, '');
  return stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && /\d{1,3}/.test(l))
    .join('\n')
    .slice(0, 25_000);
}

const answersRecoveryResponseSchema = z.object({
  items: z
    .array(
      z.object({
        n: z.number().int().positive(),
        u: z.string().nullable(),
      }),
    )
    .default([]),
});

const ANSWERS_RECOVERY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          u: { type: 'STRING', nullable: true },
        },
        required: ['n', 'u'],
      },
    },
  },
  required: ['items'],
};

const MAX_INLINE_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? trimmed;
}

function normalizeCandidateValue(
  raw: string | null,
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
): { status: 'ANSWERED' | 'BLANK'; value: string | null } | null {
  if (raw === null) return { status: 'BLANK', value: null };
  const token = raw.trim().toUpperCase();
  if (!token || token === '-' || token === 'BLANK' || token === 'BRANCO' || token === 'NULA') {
    return { status: 'BLANK', value: null };
  }
  if (evaluationMode === 'TRUE_FALSE') {
    if (token === 'C' || token === 'CERTO' || token === 'TRUE') {
      return { status: 'ANSWERED', value: 'TRUE' };
    }
    if (token === 'E' || token === 'ERRADO' || token === 'FALSE') {
      return { status: 'ANSWERED', value: 'FALSE' };
    }
    return null;
  }
  if (/^[A-E]$/.test(token)) {
    return { status: 'ANSWERED', value: token };
  }
  return null;
}

export class GeminiAnswersRecoveryProvider implements AnswersRecoveryProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  async recoverAnswers(input: {
    expectedTotal: number;
    targetNumbers: number[];
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    ocrText?: string | null;
    imageBytes?: Buffer | null;
    mimeType?: string | null;
    isSanitizedCrop?: boolean;
    onRetry?: GeminiRetryCallback;
  }): Promise<AnswersRecoveryResult> {
    if (input.targetNumbers.length === 0) {
      return {
        items: [],
        inputTokens: null,
        outputTokens: null,
        model: this.model,
        warnings: [],
      };
    }

    const allowedSet = new Set(input.targetNumbers);
    const validDesc =
      input.evaluationMode === 'SINGLE_CHOICE'
        ? '"A", "B", "C", "D", "E" ou null (em branco)'
        : '"C", "E" ou null (em branco)';

    const sanitizedOcrText = sanitizeAnswersOcrText(input.ocrText);
    const parts: Array<Record<string, unknown>> = [
      {
        text: [
          'Voce e um leitor preciso de recortes sanitizados de marcacoes de concursos publicos brasileiros.',
          `Analise SOMENTE as questoes duvidosas solicitadas (de 1 ate ${input.expectedTotal}): ${input.targetNumbers.join(', ')}.`,
          `Valores permitidos para u: ${validDesc}.`,
          'Regras estritas:',
          '- Nao invente marcacoes. Se a questao estiver claramente em branco, retorne u: null.',
          '- Retorne APENAS os numeros solicitados acima; nunca altere questoes ja confirmadas.',
          '- Nao duplique numeros.',
          sanitizedOcrText ? `\nTEXTO SANITIZADO DAS MARCAÇÕES:\n${sanitizedOcrText}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ];

    const mime = (input.mimeType ?? '').toLowerCase();
    // Decisão 27: nunca enviar cartão original nem PDF original sem recorte sanitizado
    const cropAllowed = input.isSanitizedCrop !== false && mime !== 'application/pdf';
    const canInlineImage =
      cropAllowed &&
      input.imageBytes &&
      input.imageBytes.length > 0 &&
      input.imageBytes.length <= MAX_INLINE_IMAGE_BYTES &&
      mime.startsWith('image/');

    if (canInlineImage) {
      parts.push({
        inlineData: {
          mimeType: mime || 'image/png',
          data: input.imageBytes!.toString('base64'),
        },
      });
    }

    if (!sanitizedOcrText && !canInlineImage) {
      return {
        items: [],
        inputTokens: null,
        outputTokens: null,
        model: this.model,
        warnings: [
          input.isSanitizedCrop === false || mime === 'application/pdf'
            ? 'Envio bloqueado pela política de privacidade (Decisão 27): apenas recortes sanitizados podem ser enviados.'
            : 'Sem texto sanitizado nem recorte utilizável para recuperar respostas via IA.',
        ],
      };
    }

    const res = await callGeminiWithRetry({
      apiKey: this.apiKey,
      model: this.model,
      operation: 'ANSWERS_RECOVERY',
      payload: {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: ANSWERS_RECOVERY_RESPONSE_SCHEMA,
        },
      },
      onRetry: input.onRetry,
    });

    if (!res.ok || !res.body) {
      const msg =
        res.errorStatus === 'RATE_LIMITED'
          ? 'Cota diária da IA esgotada para esta leitura. Tente novamente no próximo dia.'
          : (res.error ?? 'Gemini Answers Recovery falhou.');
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
      const msg = 'Resgate da folha de respostas bloqueado pelo filtro RECITATION da API Gemini.';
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

    const respParts = body.candidates?.[0]?.content?.parts ?? [];
    const rawText = respParts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      const msg = `Gemini Answers Recovery retornou resposta vazia (finishReason=${finishReason ?? 'UNKNOWN'}).`;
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
      const msg = 'Gemini Answers Recovery retornou JSON inválido.';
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

    const validated = answersRecoveryResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      const msg = 'Gemini Answers Recovery fora do schema esperado.';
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
    const items: RecoveredAnswerItem[] = [];
    const rejectedOutOfScope: number[] = [];
    for (const row of validated.data.items) {
      if (!allowedSet.has(row.n)) {
        rejectedOutOfScope.push(row.n);
        continue;
      }
      if (seen.has(row.n)) continue;
      const norm = normalizeCandidateValue(row.u, input.evaluationMode);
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
      warnings:
        rejectedOutOfScope.length > 0
          ? [
              `Itens fora do escopo solicitado foram descartados (${rejectedOutOfScope.join(', ')}) para proteger respostas já confirmadas.`,
            ]
          : [],
    };
  }
}

export function createGeminiAnswersRecoveryProvider(
  source: Record<string, string | undefined> = process.env,
): AnswersRecoveryProvider | null {
  const env = parseServerEnv(source);
  if (env.CLASSIFIER_PROVIDER?.trim().toLowerCase() !== 'gemini') {
    return null;
  }
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GeminiAnswersRecoveryProvider({
    apiKey,
    model: env.GEMINI_CLASSIFIER_MODEL ?? DEFAULT_GEMINI_CLASSIFIER_MODEL,
  });
}
