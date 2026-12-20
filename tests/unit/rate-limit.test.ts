import { beforeEach, describe, expect, it } from 'vitest';
import { checkRateLimit, extractClientIp, resetRateLimits } from '@/server/security/rate-limit';

describe('server/security/rate-limit', () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it('permite requisicoes dentro do limite e bloqueia excesso na mesma janela', () => {
    const cfg = { maxRequests: 3, windowMs: 60_000 };
    const t0 = 1_000_000;

    expect(checkRateLimit('auth:127.0.0.1:login', cfg, t0)).toEqual({
      allowed: true,
      remaining: 2,
      retryAfterSeconds: 0,
    });
    expect(checkRateLimit('auth:127.0.0.1:login', cfg, t0 + 1000).remaining).toBe(1);
    expect(checkRateLimit('auth:127.0.0.1:login', cfg, t0 + 2000).remaining).toBe(0);

    const blocked = checkRateLimit('auth:127.0.0.1:login', cfg, t0 + 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Apos janela expirar, libera novamente
    const afterWindow = checkRateLimit('auth:127.0.0.1:login', cfg, t0 + 61_000);
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(2);
  });

  it('extrai IP do cabecalho x-forwarded-for com fallback seguro', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.10, 10.0.0.1' });
    expect(extractClientIp(headers)).toBe('203.0.113.10');
    expect(extractClientIp(new Headers())).toBe('127.0.0.1');
  });
});
