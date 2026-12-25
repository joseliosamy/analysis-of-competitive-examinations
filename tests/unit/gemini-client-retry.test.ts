import { describe, expect, it, vi } from 'vitest';
import {
  callGeminiWithRetry,
  resolveGeminiFallbackModels,
} from '@/modules/processing/gemini-client';

function makeJsonResponse(status: number, body: unknown, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
  });
}

describe('callGeminiWithRetry — Retry automático e fallback de modelo', () => {
  it('recupera com sucesso apos 503 na 1a e 2a tentativas e 200 na 3a', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeJsonResponse(503, { error: 'high demand' }))
      .mockResolvedValueOnce(makeJsonResponse(503, { error: 'high demand' }))
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
        }),
      );

    const retryEvents: string[] = [];
    const sleepMock = vi.fn(async () => undefined);

    const res = await callGeminiWithRetry({
      apiKey: 'fake-key',
      model: 'gemini-2.5-flash-lite',
      fallbackModels: ['gemini-2.5-flash'],
      operation: 'GAP_RECOVERY',
      payload: { contents: [] },
      maxRetries: 3,
      baseDelaysMs: [10, 20, 30],
      fetchFn: fetchMock,
      sleepFn: sleepMock,
      onRetry: (_attempt, _max, reason) => {
        retryEvents.push(reason);
      },
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.modelUsed).toBe('gemini-2.5-flash-lite');
    expect(res.fallbackModelUsed).toBeNull();
    expect(res.retriesCount).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleepMock).toHaveBeenCalledTimes(2);
    expect(retryEvents).toHaveLength(2);
    expect(retryEvents[0]).toContain('(2/3)');
    expect(retryEvents[1]).toContain('(3/3)');
  });

  it('troca automaticamente para o modelo de fallback quando o principal persiste em 503', async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url);
      calledUrls.push(s);
      if (s.includes('gemini-2.5-flash-lite')) {
        return makeJsonResponse(503, { error: 'unavailable' });
      }
      return makeJsonResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"items":[]}' }] } }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10 },
      });
    });

    const sleepMock = vi.fn(async () => undefined);
    const retryEvents: string[] = [];

    const res = await callGeminiWithRetry({
      apiKey: 'fake-key',
      model: 'gemini-2.5-flash-lite',
      fallbackModels: ['gemini-2.5-flash'],
      operation: 'KEY_RECOVERY',
      payload: { contents: [] },
      maxRetries: 3,
      baseDelaysMs: [10, 20, 30],
      fetchFn: fetchMock,
      sleepFn: sleepMock,
      onRetry: (_attempt, _max, reason) => {
        retryEvents.push(reason);
      },
    });

    expect(res.ok).toBe(true);
    expect(res.modelUsed).toBe('gemini-2.5-flash');
    expect(res.fallbackModelUsed).toBe('gemini-2.5-flash');
    expect(calledUrls.filter((u) => u.includes('gemini-2.5-flash-lite'))).toHaveLength(3);
    expect(calledUrls.filter((u) => u.includes('/gemini-2.5-flash:'))).toHaveLength(1);
    expect(retryEvents.some((r) => r.includes('gemini-2.5-flash'))).toBe(true);
  });

  it('nao faz retry em erros definitivos HTTP 400 ou 403', async () => {
    for (const status of [400, 403]) {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(makeJsonResponse(status, { error: 'bad request / forbidden' }));
      const sleepMock = vi.fn(async () => undefined);

      const res = await callGeminiWithRetry({
        apiKey: 'fake-key',
        model: 'gemini-2.5-flash-lite',
        fallbackModels: ['gemini-2.5-flash'],
        operation: 'GAP_RECOVERY',
        payload: { contents: [] },
        fetchFn: fetchMock,
        sleepFn: sleepMock,
      });

      expect(res.ok).toBe(false);
      expect(res.status).toBe(status);
      expect(res.retriesCount).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sleepMock).not.toHaveBeenCalled();
    }
  });

  it('resolveGeminiFallbackModels respeita env GEMINI_FALLBACK_MODELS e exclui modelo principal', () => {
    expect(
      resolveGeminiFallbackModels('gemini-2.5-flash-lite', {
        GEMINI_FALLBACK_MODELS: 'gemini-2.5-flash-lite, gemini-2.5-flash, gemini-2.0-flash',
      }),
    ).toEqual(['gemini-2.5-flash', 'gemini-2.0-flash']);

    expect(resolveGeminiFallbackModels('gemini-3.5-flash-lite', {})).toEqual([
      'gemini-2.5-flash-lite',
      'gemini-3-flash-preview',
    ]);
    expect(resolveGeminiFallbackModels('gemini-2.5-flash-lite', {})).toEqual([
      'gemini-3.5-flash-lite',
    ]);
  });

  it('pula modelo de fallback que retorna 404 (descontinuado) e conclui no proximo fallback', async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url);
      calledUrls.push(s);
      if (s.includes('gemini-3.5-flash-lite')) {
        return makeJsonResponse(503, { error: 'high demand' });
      }
      if (s.includes('gemini-2.5-flash:')) {
        return makeJsonResponse(404, { error: 'model no longer available' });
      }
      return makeJsonResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"questions":[]}' }] } }],
        usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 15 },
      });
    });

    const sleepMock = vi.fn(async () => undefined);
    const res = await callGeminiWithRetry({
      apiKey: 'fake-key',
      model: 'gemini-3.5-flash-lite',
      fallbackModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
      operation: 'GAP_RECOVERY',
      payload: { contents: [] },
      maxRetries: 2,
      baseDelaysMs: [10, 20],
      fetchFn: fetchMock,
      sleepFn: sleepMock,
    });

    expect(res.ok).toBe(true);
    expect(res.modelUsed).toBe('gemini-2.5-flash-lite');
    expect(res.fallbackModelUsed).toBe('gemini-2.5-flash-lite');
    expect(calledUrls.some((u) => u.includes('gemini-2.5-flash:'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('gemini-2.5-flash-lite:'))).toBe(true);
  });
});
