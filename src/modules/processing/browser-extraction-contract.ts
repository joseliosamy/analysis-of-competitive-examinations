import { z } from 'zod';

/**
 * Contrato de extracao executada no aparelho do usuario (navegador / Web Worker).
 * O servidor SEMPRE revalida rigorosamente este payload antes de aceita-lo no calculo.
 */
export const browserExtractionPayloadSchema = z.object({
  examSha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  keySha256: z.string().regex(/^[a-f0-9]{64}$/i).nullable().optional(),
  board: z.string().trim().min(1).max(60).optional(),
  evaluationMode: z.enum(['TRUE_FALSE', 'SINGLE_CHOICE']),
  coverText: z.string().max(10_000).optional(),
  metadata: z
    .object({
      titulo: z.string().trim().nullable().optional(),
      orgao: z.string().trim().nullable().optional(),
      banca: z.string().trim().nullable().optional(),
      ano: z.number().int().min(1980).max(2100).nullable().optional(),
      cargo: z.string().trim().nullable().optional(),
      caderno: z.string().trim().nullable().optional(),
      expected_questions_from_cover: z.number().int().min(1).max(300).nullable().optional(),
    })
    .optional(),
  questions: z
    .array(
      z.object({
        n: z.number().int().min(1).max(300),
        t: z.enum(['TRUE_FALSE', 'SINGLE_CHOICE']).optional(),
        s: z.string().trim().min(4).max(12_000),
        a: z.array(z.tuple([z.string().trim().min(1).max(4), z.string().nullable()])).nullable().optional(),
        p: z.array(z.number().int().positive()).default([]),
        m: z.array(z.string()).default([]),
      }),
    )
    .min(1)
    .max(300),
  keyItems: z
    .array(
      z.object({
        n: z.number().int().min(1).max(300),
        status: z.enum(['FINAL', 'PROVISIONAL', 'VALID', 'VOID', 'UNKNOWN']),
        value: z.string().nullable(),
      }),
    )
    .max(300)
    .optional(),
  durationMs: z.number().nonnegative().optional(),
});

export type BrowserExtractionPayload = z.infer<typeof browserExtractionPayloadSchema>;

/**
 * Valida se o payload extraido no navegador e completo e confiavel para pular o extrator do servidor.
 */
export function validateBrowserExtractionForServerAcceptance(
  payload: BrowserExtractionPayload,
  options?: { expectKeyItems?: boolean },
): { accepted: boolean; reason: string | null } {
  const nums = payload.questions.map((q) => q.n);
  const uniqueNums = new Set(nums);
  if (uniqueNums.size !== nums.length) {
    return { accepted: false, reason: 'Números de questão duplicados na leitura do navegador.' };
  }

  const maxN = Math.max(...nums);
  const expected = payload.metadata?.expected_questions_from_cover ?? maxN;
  if (expected > 0 && uniqueNums.size < expected) {
    return {
      accepted: false,
      reason: `Leitura do navegador incompleta (${uniqueNums.size}/${expected} questões); transferido ao servidor.`,
    };
  }

  if (payload.evaluationMode === 'SINGLE_CHOICE') {
    const missingOpts = payload.questions.some(
      (q) => !q.a || q.a.filter(([, text]) => Boolean(text && text.trim().length > 0)).length < 2,
    );
    if (missingOpts) {
      return {
        accepted: false,
        reason: 'Alternativas incompletas na leitura do navegador; transferido ao servidor.',
      };
    }
  }

  if (options?.expectKeyItems) {
    if (!payload.keyItems || payload.keyItems.length < uniqueNums.size) {
      return {
        accepted: false,
        reason: 'Gabarito incompleto na leitura do navegador; transferido ao servidor.',
      };
    }
  }

  return { accepted: true, reason: null };
}
