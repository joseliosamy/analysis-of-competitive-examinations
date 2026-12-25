import 'server-only';
import { z } from 'zod';
import { parseServerEnv } from '@/server/env';
import { DEFAULT_GEMINI_CLASSIFIER_MODEL } from './classifier/gemini-classifier';
import type { WorkerExamResponse, WorkerKeyResponse } from './worker-client';

const MAX_FALLBACK_PDF_BYTES = 18 * 1024 * 1024; // ~18 MB limite seguro para inline_data base64

const geminiExamResponseSchema = z.object({
  board: z.string().trim().min(1).optional().default('GENERIC_MC'),
  evaluation_mode: z
    .enum(['TRUE_FALSE', 'SINGLE_CHOICE'])
    .optional()
    .default('SINGLE_CHOICE'),
  materials: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        type: z
          .enum(['TEXT', 'CASE', 'TABLE', 'INSTRUCTION', 'IMAGE_DESCRIPTION', 'OTHER'])
          .optional()
          .default('TEXT'),
        content: z.string(),
        pages: z.array(z.number().int().positive()).optional().default([]),
      }),
    )
    .optional()
    .default([]),
  questions: z
    .array(
      z.object({
        n: z.number().int().positive(),
        t: z.enum(['TRUE_FALSE', 'SINGLE_CHOICE']).optional(),
        s: z.string().trim().min(1),
        a: z
          .array(
            z.object({
              label: z.string().trim().min(1),
              text: z.string(),
            }),
          )
          .nullable()
          .optional(),
        p: z.array(z.number().int().positive()).optional().default([]),
        m: z.array(z.string().trim().min(1)).optional().default([]),
      }),
    )
    .default([]),
});

const geminiKeyResponseSchema = z.object({
  board: z.string().trim().min(1).optional(),
  evaluation_mode: z.enum(['TRUE_FALSE', 'SINGLE_CHOICE']).optional(),
  items: z
    .array(
      z.object({
        n: z.number().int().positive(),
        status: z.enum(['VALID', 'VOID', 'UNKNOWN']),
        value: z.string().nullable().optional().default(null),
      }),
    )
    .default([]),
});

const EXAM_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    board: { type: 'STRING' },
    evaluation_mode: { type: 'STRING', enum: ['TRUE_FALSE', 'SINGLE_CHOICE'] },
    materials: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          type: {
            type: 'STRING',
            enum: ['TEXT', 'CASE', 'TABLE', 'INSTRUCTION', 'IMAGE_DESCRIPTION', 'OTHER'],
          },
          content: { type: 'STRING' },
          pages: { type: 'ARRAY', items: { type: 'INTEGER' } },
        },
        required: ['id', 'type', 'content', 'pages'],
      },
    },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          t: { type: 'STRING', enum: ['TRUE_FALSE', 'SINGLE_CHOICE'] },
          s: { type: 'STRING' },
          a: {
            type: 'ARRAY',
            nullable: true,
            items: {
              type: 'OBJECT',
              properties: {
                label: { type: 'STRING' },
                text: { type: 'STRING' },
              },
              required: ['label', 'text'],
            },
          },
          p: { type: 'ARRAY', items: { type: 'INTEGER' } },
          m: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['n', 's', 'p', 'm'],
      },
    },
  },
  required: ['board', 'evaluation_mode', 'materials', 'questions'],
};

const KEY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    board: { type: 'STRING' },
    evaluation_mode: { type: 'STRING', enum: ['TRUE_FALSE', 'SINGLE_CHOICE'] },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          n: { type: 'INTEGER' },
          status: { type: 'STRING', enum: ['VALID', 'VOID', 'UNKNOWN'] },
          value: { type: 'STRING', nullable: true },
        },
        required: ['n', 'status', 'value'],
      },
    },
  },
  required: ['items'],
};

export interface VisionUsageMeta {
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
}

export interface PdfVisionFallbackExtractor {
  extractExam(
    pdfBytes: Buffer,
    fileName: string,
  ): Promise<WorkerExamResponse & VisionUsageMeta>;
  extractKey(
    pdfBytes: Buffer,
    fileName: string,
    versionType: 'FINAL' | 'PROVISIONAL',
  ): Promise<WorkerKeyResponse & VisionUsageMeta>;
}

function normalizeBoardName(raw: string): string {
  const upper = raw.toUpperCase();
  if (upper.includes('CEBRASPE') || upper.includes('CESPE')) return 'CEBRASPE';
  if (upper.includes('FGV')) return 'FGV';
  if (upper.includes('FCC')) return 'FCC';
  if (upper.includes('VUNESP')) return 'VUNESP';
  if (upper.includes('CESGRANRIO')) return 'CESGRANRIO';
  return raw.trim() || 'GENERIC_MC';
}

function normalizeKeyValue(rawStatus: string, rawValue: string | null | undefined): {
  status: string;
  value: string | null;
} {
  if (rawStatus === 'VOID') return { status: 'VOID', value: null };
  if (rawStatus === 'UNKNOWN' || !rawValue) return { status: 'UNKNOWN', value: null };

  const clean = rawValue.trim().toUpperCase();
  if (clean === 'X' || clean === 'ANULADA' || clean === 'ANULADO') {
    return { status: 'VOID', value: null };
  }
  if (clean === 'C' || clean === 'CERTO' || clean === 'TRUE') {
    return { status: 'VALID', value: 'TRUE' };
  }
  if (clean === 'E' || clean === 'ERRADO' || clean === 'FALSE') {
    return { status: 'VALID', value: 'FALSE' };
  }
  if (/^[A-E]$/.test(clean)) {
    return { status: 'VALID', value: clean };
  }
  return { status: 'UNKNOWN', value: null };
}

function stripJsonCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? trimmed;
}

interface GeminiGenerateBody {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
  promptFeedback?: {
    blockReason?: string;
    blockReasonMessage?: string;
  };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

function extractResponseText(body: GeminiGenerateBody): string {
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const nonThought = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (nonThought) return nonThought;

  return parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

function describeEmptyGeminiResponse(body: GeminiGenerateBody, model: string): string {
  const blockReason = body.promptFeedback?.blockReason;
  const finishReason = body.candidates?.[0]?.finishReason;
  const candidatesCount = body.candidates?.length ?? 0;
  const outTokens = body.usageMetadata?.candidatesTokenCount ?? 0;
  const details = [
    `modelo=${model}`,
    `candidates=${candidatesCount}`,
    ...(blockReason ? [`blockReason=${blockReason}`] : []),
    ...(finishReason ? [`finishReason=${finishReason}`] : []),
    `outputTokens=${outTokens}`,
  ].join(', ');
  return `Gemini Vision API retornou resposta vazia (${details}).`;
}

async function callGeminiWithPdf(params: {
  apiKey: string;
  model: string;
  pdfBytes: Buffer;
  prompt: string;
  responseSchema: Record<string, unknown>;
}): Promise<{
  parsed: unknown;
  inputTokens: number | null;
  outputTokens: number | null;
}> {
  if (params.pdfBytes.byteLength > MAX_FALLBACK_PDF_BYTES) {
    throw new Error(
      'PDF muito grande para leitura por imagem via Gemini (limite de 18 MB).',
    );
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`;
  const pdfBase64 = params.pdfBytes.toString('base64');

  async function invoke(useStrictSchema: boolean): Promise<GeminiGenerateBody> {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.0,
      responseMimeType: 'application/json',
    };
    if (useStrictSchema) {
      generationConfig.responseSchema = params.responseSchema;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                inline_data: {
                  mime_type: 'application/pdf',
                  data: pdfBase64,
                },
              },
              {
                text: useStrictSchema
                  ? params.prompt
                  : `${params.prompt}\n\nRetorne APENAS um objeto JSON valido seguindo exatamente este schema:\n${JSON.stringify(params.responseSchema)}`,
              },
            ],
          },
        ],
        generationConfig,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `Gemini Vision API erro ${response.status}: ${errText.slice(0, 300)}`,
      );
    }

    return (await response.json()) as GeminiGenerateBody;
  }

  let body = await invoke(true);
  let rawText = extractResponseText(body);

  // Retry sem responseSchema estrito se o decoder retornou vazio sem bloqueio de seguranca
  const firstBlock = body.promptFeedback?.blockReason;
  const firstFinish = body.candidates?.[0]?.finishReason;
  if (
    !rawText &&
    !firstBlock &&
    firstFinish !== 'SAFETY' &&
    firstFinish !== 'RECITATION'
  ) {
    body = await invoke(false);
    rawText = extractResponseText(body);
  }

  if (!rawText) {
    throw new Error(describeEmptyGeminiResponse(body, params.model));
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonCodeFence(rawText));
  } catch {
    throw new Error(
      `Gemini Vision API retornou JSON inválido ou truncado (finishReason=${body.candidates?.[0]?.finishReason ?? 'UNKNOWN'}).`,
    );
  }

  return {
    parsed,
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

export class GeminiPdfFallbackExtractor implements PdfVisionFallbackExtractor {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: { apiKey: string; model?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;
  }

  async extractExam(
    pdfBytes: Buffer,
    _fileName: string,
  ): Promise<WorkerExamResponse & VisionUsageMeta> {
    const prompt = [
      'Voce e um extrator fiel de cadernos de prova de concursos publicos brasileiros a partir das imagens do PDF.',
      'Extraia TODAS as questoes e textos de apoio com preservacao integral do texto original.',
      'Regras obrigatorias:',
      '- NUNCA resuma, reescreva, pule ou invente questoes.',
      '- NUNCA responda nem resolva as questoes.',
      '- Identifique a banca (ex.: CESGRANRIO, FGV, FCC, VUNESP, CEBRASPE) e evaluation_mode ("TRUE_FALSE" para Certo/Errado, "SINGLE_CHOICE" para multipla escolha).',
      '- Para multipla escolha, preencha "a" com cada alternativa ({ label: "A", text: "..." }).',
      '- Para Certo/Errado, defina "a": null.',
      '- Textos de apoio/instrucoes compartilhados devem ir em "materials" com ids M001, M002... e referenciados no campo "m" de cada questao vinculada.',
      '- Preserve a numeracao original em "n" e o(s) numero(s) da pagina em "p".',
    ].join('\n');

    const { parsed, inputTokens, outputTokens } = await callGeminiWithPdf({
      apiKey: this.apiKey,
      model: this.model,
      pdfBytes,
      prompt,
      responseSchema: EXAM_RESPONSE_SCHEMA,
    });

    const data = geminiExamResponseSchema.parse(parsed);
    const materialIds = new Set(data.materials.map((m) => m.id));
    const board = normalizeBoardName(data.board);

    const questions = data.questions
      .slice()
      .sort((a, b) => a.n - b.n)
      .map((q) => ({
        n: q.n,
        t: q.t ?? data.evaluation_mode,
        s: q.s,
        a:
          q.a && q.a.length > 0
            ? (q.a.map((alt) => [alt.label.trim().toUpperCase(), alt.text]) as Array<
                [string, string | null]
              >)
            : null,
        p: q.p,
        m: q.m.filter((ref) => materialIds.has(ref)),
      }));

    return {
      ok: true,
      board,
      evaluation_mode: data.evaluation_mode,
      questions,
      materials: data.materials.map((m) => ({
        id: m.id,
        type: m.type,
        content: m.content,
        document_ref: 'D1',
        pages: m.pages,
      })),
      missing_numbers: [],
      duplicated_numbers: [],
      review_required: questions.map((q) => q.n),
      warnings: [
        `O PDF do caderno não possuía texto selecionável legível; a extração foi realizada automaticamente via Gemini (visão de imagem — ${this.model}). Revise os enunciados e alternativas antes de confirmar.`,
      ],
      inputTokens,
      outputTokens,
      model: this.model,
    };
  }

  async extractKey(
    pdfBytes: Buffer,
    _fileName: string,
    versionType: 'FINAL' | 'PROVISIONAL',
  ): Promise<WorkerKeyResponse & VisionUsageMeta> {
    const prompt = [
      'Voce e um extrator fiel de gabaritos oficiais de concursos publicos brasileiros a partir das imagens do PDF.',
      'Extraia TODOS os itens numerados com seu respectivo gabarito.',
      'Regras obrigatorias:',
      '- NUNCA invente ou pule itens.',
      '- Se o PDF tiver multiplas colunas/gabaritos ou multiplos cargos, extraia o gabarito principal (Gabarito 1) quando aplicavel.',
      '- Use status="VALID" e value="A".."E" (multipla escolha) ou "TRUE"/"FALSE" (Certo/Errado: C=TRUE, E=FALSE).',
      '- Para questoes anuladas (X / ANULADA / *), use status="VOID" e value=null.',
      '- Se ilegivel, use status="UNKNOWN" e value=null.',
    ].join('\n');

    const { parsed, inputTokens, outputTokens } = await callGeminiWithPdf({
      apiKey: this.apiKey,
      model: this.model,
      pdfBytes,
      prompt,
      responseSchema: KEY_RESPONSE_SCHEMA,
    });

    const data = geminiKeyResponseSchema.parse(parsed);
    const items = data.items
      .slice()
      .sort((a, b) => a.n - b.n)
      .map((item) => {
        const normalized = normalizeKeyValue(item.status, item.value);
        return { n: item.n, status: normalized.status, value: normalized.value };
      });

    return {
      ok: true,
      board: data.board ? normalizeBoardName(data.board) : undefined,
      evaluation_mode: data.evaluation_mode,
      version_type: versionType,
      items,
      void_numbers: items.filter((i) => i.status === 'VOID').map((i) => i.n),
      warnings: [
        `O PDF do gabarito não possuía texto selecionável legível; a leitura foi realizada automaticamente via Gemini (visão de imagem — ${this.model}). Confira o gabarito antes de confirmar.`,
      ],
      inputTokens,
      outputTokens,
      model: this.model,
    };
  }
}

export function createGeminiPdfFallbackExtractor(
  source: Record<string, string | undefined> = process.env,
): PdfVisionFallbackExtractor | null {
  const env = parseServerEnv(source);
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GeminiPdfFallbackExtractor({
    apiKey,
    model: env.GEMINI_CLASSIFIER_MODEL ?? DEFAULT_GEMINI_CLASSIFIER_MODEL,
  });
}
