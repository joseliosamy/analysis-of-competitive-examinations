import { describe, expect, it, vi } from 'vitest';
import {
  GeminiAnswersRecoveryProvider,
  sanitizeAnswersOcrText,
} from '@/modules/processing/answers-recovery';
import * as geminiClient from '@/modules/processing/gemini-client';

describe('Privacidade e envio mínimo na recuperação de respostas (Decisão 27)', () => {
  it('remove CPF, e-mail, nome e assinatura do texto OCR antes de enviar ao Gemini', () => {
    const dirty = [
      'NOME: JOAO DA SILVA',
      'CPF: 123.456.789-00',
      'INSCRIÇÃO: 99887766',
      'EMAIL: joao@example.com',
      '01 A',
      '02 B',
      'ASSINATURA DO CANDIDATO',
    ].join('\n');
    const clean = sanitizeAnswersOcrText(dirty);
    expect(clean).not.toContain('JOAO');
    expect(clean).not.toContain('123.456.789-00');
    expect(clean).not.toContain('99887766');
    expect(clean).not.toContain('joao@example.com');
    expect(clean).toContain('01 A');
    expect(clean).toContain('02 B');
  });

  it('bloqueia envio de imagem não recortada (isSanitizedCrop=false) ou PDF original', async () => {
    const spy = vi.spyOn(geminiClient, 'callGeminiWithRetry');
    const provider = new GeminiAnswersRecoveryProvider({ apiKey: 'test-key-not-used' });

    const resRaw = await provider.recoverAnswers({
      expectedTotal: 100,
      targetNumbers: [14, 24],
      evaluationMode: 'SINGLE_CHOICE',
      imageBytes: Buffer.from('fake-raw-sheet'),
      mimeType: 'image/jpeg',
      isSanitizedCrop: false,
    });
    expect(resRaw.items).toEqual([]);
    expect(resRaw.warnings[0]).toContain('Decisão 27');
    expect(spy).not.toHaveBeenCalled();

    const resPdf = await provider.recoverAnswers({
      expectedTotal: 100,
      targetNumbers: [14],
      evaluationMode: 'SINGLE_CHOICE',
      imageBytes: Buffer.from('%PDF-1.4 fake'),
      mimeType: 'application/pdf',
      isSanitizedCrop: true,
    });
    expect(resPdf.items).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('descarta itens fora do escopo solicitado e informa cota diária esgotada', async () => {
    const spy = vi.spyOn(geminiClient, 'callGeminiWithRetry').mockResolvedValueOnce({
      ok: true,
      status: 200,
      modelUsed: 'gemini-test',
      fallbackModelUsed: null,
      retriesCount: 0,
      inputTokens: 100,
      outputTokens: 20,
      errorStatus: 'SUCCESS',
      error: null,
      retryAfterMs: null,
      body: {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    items: [
                      { n: 1, u: 'E' }, // já confirmada, fora de targetNumbers -> deve ser descartada!
                      { n: 14, u: 'C' },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      },
    });

    const provider = new GeminiAnswersRecoveryProvider({ apiKey: 'test-key' });
    const okRes = await provider.recoverAnswers({
      expectedTotal: 50,
      targetNumbers: [14],
      evaluationMode: 'SINGLE_CHOICE',
      imageBytes: Buffer.from('sanitized-crop-png'),
      mimeType: 'image/png',
      isSanitizedCrop: true,
    });
    expect(okRes.items).toEqual([{ n: 14, status: 'ANSWERED', value: 'C' }]);
    expect(okRes.warnings[0]).toContain('1');

    spy.mockResolvedValueOnce({
      ok: false,
      status: 429,
      modelUsed: 'gemini-test',
      fallbackModelUsed: null,
      retriesCount: 2,
      inputTokens: null,
      outputTokens: null,
      errorStatus: 'RATE_LIMITED',
      error: '429 RESOURCE_EXHAUSTED',
      retryAfterMs: null,
      body: null,
    });

    const quotaRes = await provider.recoverAnswers({
      expectedTotal: 50,
      targetNumbers: [14],
      evaluationMode: 'SINGLE_CHOICE',
      imageBytes: Buffer.from('sanitized-crop-png'),
      mimeType: 'image/png',
      isSanitizedCrop: true,
    });
    expect(quotaRes.errorStatus).toBe('RATE_LIMITED');
    expect(quotaRes.error).toContain('próximo dia');
    spy.mockRestore();
  });
});
