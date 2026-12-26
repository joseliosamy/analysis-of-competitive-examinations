import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseOfficialKeyText } from '@/modules/processing/answer-text-parser';
import { GeminiKeyRecoveryProvider } from '@/modules/processing/key-recovery';

const callGeminiMock = vi.fn();

vi.mock('@/modules/processing/gemini-client', () => ({
  callGeminiWithRetry: (...args: unknown[]) => callGeminiMock(...args),
}));

afterEach(() => {
  callGeminiMock.mockReset();
});

describe('Pipeline Universal de Gabaritos — Key Recovery v2 e Parser Oficial', () => {
  it('parseOfficialKeyText suporta TRUE_FALSE e SINGLE_CHOICE com anuladas (X, *, Anul, Anulada)', () => {
    const tfSeq = parseOfficialKeyText('CEEX*C', 6, { questionType: 'TRUE_FALSE' });
    expect(tfSeq.formatDetected).toBe('CONTINUOUS');
    expect(tfSeq.errors).toEqual([]);
    expect(tfSeq.items).toEqual([
      { n: 1, status: 'FINAL', value: 'TRUE' },
      { n: 2, status: 'FINAL', value: 'FALSE' },
      { n: 3, status: 'FINAL', value: 'FALSE' },
      { n: 4, status: 'VOID', value: null },
      { n: 5, status: 'VOID', value: null },
      { n: 6, status: 'FINAL', value: 'TRUE' },
    ]);

    const tfNum = parseOfficialKeyText('1C 2E 49X 50-Anulada', 120, {
      questionType: 'TRUE_FALSE',
      versionType: 'PROVISIONAL',
    });
    expect(tfNum.formatDetected).toBe('NUMBERED');
    expect(tfNum.items).toEqual([
      { n: 1, status: 'PROVISIONAL', value: 'TRUE' },
      { n: 2, status: 'PROVISIONAL', value: 'FALSE' },
      { n: 49, status: 'VOID', value: null },
      { n: 50, status: 'VOID', value: null },
    ]);

    const mcSeq = parseOfficialKeyText('ABECD*', 6, { questionType: 'SINGLE_CHOICE' });
    expect(mcSeq.items[0]).toEqual({ n: 1, status: 'VALID', value: 'A' });
    expect(mcSeq.items[5]).toEqual({ n: 6, status: 'VOID', value: null });

    const mcNum = parseOfficialKeyText('1-B 2-D 37-Anul', 50, { questionType: 'SINGLE_CHOICE' });
    expect(mcNum.items).toEqual([
      { n: 1, status: 'VALID', value: 'B' },
      { n: 2, status: 'VALID', value: 'D' },
      { n: 37, status: 'VOID', value: null },
    ]);
  });

  it('divide 120 itens em 3 lotes de 40 e executa 2a passada focada nos remanescentes', async () => {
    const provider = new GeminiKeyRecoveryProvider({ apiKey: 'fake-key' });
    const all120 = Array.from({ length: 120 }, (_, i) => i + 1);

    // Lote 1 (1-40): omite 40 propositalmente para acionar 2a passada
    callGeminiMock
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 100,
        outputTokens: 50,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: Array.from({ length: 39 }, (_, i) => ({ n: i + 1, answer: 'C' })),
                    }),
                  },
                ],
              },
            },
          ],
        },
      })
      // Lote 2 (41-80)
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 100,
        outputTokens: 50,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: Array.from({ length: 40 }, (_, i) => ({ n: i + 41, answer: 'E' })),
                    }),
                  },
                ],
              },
            },
          ],
        },
      })
      // Lote 3 (81-120)
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 100,
        outputTokens: 50,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: Array.from({ length: 40 }, (_, i) => ({
                        n: i + 81,
                        answer: i + 81 === 120 ? 'X' : 'C',
                      })),
                    }),
                  },
                ],
              },
            },
          ],
        },
      })
      // 2a passada focada apenas no item 40
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 30,
        outputTokens: 10,
        body: {
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ items: [{ n: 40, answer: 'E' }] }) }],
              },
            },
          ],
        },
      });

    const res = await provider.recoverMissingKeys({
      rawText: 'gabarito',
      missingNumbers: all120,
      evaluationMode: 'TRUE_FALSE',
      versionType: 'FINAL',
      boardHint: 'CEBRASPE',
      positionHint: 'Técnico do Seguro Social',
    });

    expect(callGeminiMock).toHaveBeenCalledTimes(4);
    expect(res.items).toHaveLength(120);
    expect(res.items.find((x) => x.n === 40)).toEqual({ n: 40, status: 'FINAL', value: 'FALSE' });
    expect(res.items.find((x) => x.n === 120)).toEqual({ n: 120, status: 'VOID', value: null });
    expect(res.inputTokens).toBe(330);
    expect(res.outputTokens).toBe(160);
  });

  it('faz fallback automatico anti-RECITATION (Visual -> Texto) quando PDF inline e bloqueado', async () => {
    const provider = new GeminiKeyRecoveryProvider({ apiKey: 'fake-key' });

    callGeminiMock
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 80,
        outputTokens: 0,
        body: { candidates: [{ finishReason: 'RECITATION' }] },
      })
      .mockResolvedValueOnce({
        ok: true,
        modelUsed: 'gemini-test',
        retriesCount: 0,
        inputTokens: 60,
        outputTokens: 20,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: [
                        { n: 1, answer: 'C' },
                        { n: 2, answer: 'E' },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        },
      });

    const res = await provider.recoverMissingKeys({
      rawText: '1 C\n2 E',
      missingNumbers: [1, 2],
      evaluationMode: 'TRUE_FALSE',
      versionType: 'FINAL',
      pdfBytes: Buffer.from('%PDF-1.4 fake'),
      mimeType: 'application/pdf',
    });

    expect(callGeminiMock).toHaveBeenCalledTimes(2);
    expect(res.modeUsed).toBe('MIXED');
    expect(res.items).toEqual([
      { n: 1, status: 'FINAL', value: 'TRUE' },
      { n: 2, status: 'FINAL', value: 'FALSE' },
    ]);
    expect(res.warnings.some((w) => w.includes('modo texto'))).toBe(true);
  });
});
