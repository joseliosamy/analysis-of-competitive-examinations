import { describe, expect, it } from 'vitest';
import {
  getEnvDiagnostics,
  parsePublicEnv,
  parseServerEnv,
  requireDatabaseUrl,
} from '@/server/env';

describe('server/env', () => {
  it('aplica URL local padrao quando NEXT_PUBLIC_APP_URL nao e fornecida', () => {
    const result = parsePublicEnv({});
    expect(result.NEXT_PUBLIC_APP_URL).toBe('http://localhost:3000');
  });

  it('rejeita NEXT_PUBLIC_APP_URL invalida com mensagem diagnostica clara', () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_APP_URL: 'nao-e-uma-url' })).toThrow(
      /Configuracao publica invalida/,
    );
  });

  it('aceita variaveis opcionais ausentes no ambiente inicial', () => {
    const diagnostics = getEnvDiagnostics({ NODE_ENV: 'development' });
    expect(diagnostics).toEqual({
      nodeEnv: 'development',
      appUrl: 'http://localhost:3000',
      databaseConfigured: false,
      databaseUnpooledConfigured: false,
      authSecretConfigured: false,
    });
  });

  it('valida formato de DATABASE_URL e comprimento minimo de BETTER_AUTH_SECRET', () => {
    expect(() =>
      parseServerEnv({
        DATABASE_URL: 'mysql://user:pass@host/db',
      }),
    ).toThrow(/postgres:\/\//);

    expect(() =>
      parseServerEnv({
        BETTER_AUTH_SECRET: 'curta-demais',
      }),
    ).toThrow(/pelo menos 32 caracteres/);
  });

  it('requireDatabaseUrl lanca erro claro quando DATABASE_URL nao esta definida', () => {
    expect(() => requireDatabaseUrl({})).toThrow(/DATABASE_URL nao configurada/);
  });

  it('requireDatabaseUrl retorna a URL quando configurada corretamente', () => {
    const fakeUrl = 'postgresql://user:pass@ep-demo-pooler.us-east-1.aws.neon.tech/neondb';
    expect(requireDatabaseUrl({ DATABASE_URL: fakeUrl })).toBe(fakeUrl);
  });
});
