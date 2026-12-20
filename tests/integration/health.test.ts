import { afterEach, describe, expect, it } from 'vitest';
import { GET } from '@/app/api/health/route';

describe('GET /api/health', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('retorna status ok, headers de privacidade/no-store e nao vaza segredos quando DB nao esta configurado', async () => {
    delete process.env.DATABASE_URL;

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = (await response.json()) as {
      status: string;
      checks: {
        app: string;
        database: { configured: boolean; status: string };
      };
    };

    expect(body.status).toBe('ok');
    expect(body.checks.app).toBe('ok');
    expect(body.checks.database.configured).toBe(false);
    expect(body.checks.database.status).toBe('not_configured');
  });
});
