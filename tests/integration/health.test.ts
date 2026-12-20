import { afterEach, describe, expect, it } from 'vitest';
import { GET } from '@/app/api/health/route';

describe('GET /api/health', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
  });

  it('retorna status ok, headers de privacidade/no-store e driver de banco sem vazar segredos', async () => {
    delete process.env.DATABASE_URL;
    process.env.PGLITE_DATA_DIR = 'memory://';
    (process.env as Record<string, string | undefined>).NODE_ENV = 'test';

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = (await response.json()) as {
      status: string;
      checks: {
        app: string;
        database: { configured: boolean; driver: string; status: string };
      };
    };

    expect(body.status).toBe('ok');
    expect(body.checks.app).toBe('ok');
    expect(body.checks.database.configured).toBe(false);
    expect(body.checks.database.driver).toBe('pglite_local');
    expect(body.checks.database.status).toBe('connected');
  });
});
