import 'server-only';
import { z } from 'zod';

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'Deve ser uma URL PostgreSQL valida (postgres:// ou postgresql://).',
  );

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z
    .string()
    .trim()
    .url('NEXT_PUBLIC_APP_URL deve ser uma URL valida.')
    .default('http://localhost:3000'),
});

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: postgresUrlSchema.optional(),
  DATABASE_URL_UNPOOLED: postgresUrlSchema.optional(),
  BETTER_AUTH_SECRET: z
    .string()
    .trim()
    .min(32, 'BETTER_AUTH_SECRET deve ter pelo menos 32 caracteres.')
    .optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface EnvDiagnostics {
  nodeEnv: ServerEnv['NODE_ENV'];
  appUrl: string;
  databaseConfigured: boolean;
  databaseUnpooledConfigured: boolean;
  authSecretConfigured: boolean;
}

export function parsePublicEnv(
  source: Record<string, string | undefined> = process.env,
): PublicEnv {
  const result = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL || undefined,
  });

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracao publica invalida: ${details}`);
  }

  return result.data;
}

export function parseServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  const result = serverEnvSchema.safeParse({
    NODE_ENV: source.NODE_ENV || undefined,
    DATABASE_URL: source.DATABASE_URL || undefined,
    DATABASE_URL_UNPOOLED: source.DATABASE_URL_UNPOOLED || undefined,
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET || undefined,
  });

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracao de ambiente invalida: ${details}`);
  }

  return result.data;
}

export function requireDatabaseUrl(
  source: Record<string, string | undefined> = process.env,
): string {
  const env = parseServerEnv(source);
  if (!env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL nao configurada. Defina a connection string pooled do Neon PostgreSQL em .env.local (consulte .env.example).',
    );
  }
  return env.DATABASE_URL;
}

export function getEnvDiagnostics(
  source: Record<string, string | undefined> = process.env,
): EnvDiagnostics {
  const publicEnv = parsePublicEnv(source);
  const serverEnv = parseServerEnv(source);

  return {
    nodeEnv: serverEnv.NODE_ENV,
    appUrl: publicEnv.NEXT_PUBLIC_APP_URL,
    databaseConfigured: Boolean(serverEnv.DATABASE_URL),
    databaseUnpooledConfigured: Boolean(serverEnv.DATABASE_URL_UNPOOLED),
    authSecretConfigured: Boolean(serverEnv.BETTER_AUTH_SECRET),
  };
}
