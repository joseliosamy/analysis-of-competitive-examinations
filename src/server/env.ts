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
  ALLOW_LOCAL_PGLITE: z.enum(['true', 'false']).optional(),
  PGLITE_DATA_DIR: z.string().trim().min(1).optional(),
  STORAGE_PROVIDER: z.enum(['LOCAL', 'R2']).optional(),
  R2_ACCOUNT_ID: z.string().trim().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
  R2_BUCKET_NAME: z.string().trim().min(1).optional(),
  EXTRACTOR_WORKER_URL: z.string().trim().url().optional(),
  EXTRACTOR_WORKER_SECRET: z.string().trim().min(16).optional(),
  CLASSIFIER_PROVIDER: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(['gemini', 'mock']))
    .optional(),
  GEMINI_API_KEY: z.string().trim().min(1).optional(),
  GEMINI_CLASSIFIER_MODEL: z.string().trim().min(1).optional(),
  GEMINI_FALLBACK_MODELS: z.string().trim().min(1).optional(),
  CLASSIFIER_BATCH_SIZE: z.coerce.number().int().min(1).max(50).optional(),
  INGESTION_API_TOKEN: z.string().trim().min(16).optional(),
  INGESTION_SYSTEM_USER_ID: z.string().uuid().optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface EnvDiagnostics {
  nodeEnv: ServerEnv['NODE_ENV'];
  appUrl: string;
  databaseConfigured: boolean;
  databaseUnpooledConfigured: boolean;
  databaseDriver: 'neon' | 'pglite_local' | 'unconfigured';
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
    ALLOW_LOCAL_PGLITE: source.ALLOW_LOCAL_PGLITE || undefined,
    PGLITE_DATA_DIR: source.PGLITE_DATA_DIR || undefined,
    STORAGE_PROVIDER: source.STORAGE_PROVIDER || undefined,
    R2_ACCOUNT_ID: source.R2_ACCOUNT_ID || undefined,
    R2_ACCESS_KEY_ID: source.R2_ACCESS_KEY_ID || undefined,
    R2_SECRET_ACCESS_KEY: source.R2_SECRET_ACCESS_KEY || undefined,
    R2_BUCKET_NAME: source.R2_BUCKET_NAME || undefined,
    EXTRACTOR_WORKER_URL: source.EXTRACTOR_WORKER_URL || undefined,
    EXTRACTOR_WORKER_SECRET: source.EXTRACTOR_WORKER_SECRET || undefined,
    CLASSIFIER_PROVIDER: source.CLASSIFIER_PROVIDER || undefined,
    GEMINI_API_KEY: source.GEMINI_API_KEY || undefined,
    GEMINI_CLASSIFIER_MODEL: source.GEMINI_CLASSIFIER_MODEL || undefined,
    GEMINI_FALLBACK_MODELS: source.GEMINI_FALLBACK_MODELS || undefined,
    CLASSIFIER_BATCH_SIZE: source.CLASSIFIER_BATCH_SIZE || undefined,
    INGESTION_API_TOKEN: source.INGESTION_API_TOKEN || undefined,
    INGESTION_SYSTEM_USER_ID: source.INGESTION_SYSTEM_USER_ID || undefined,
  });

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracao de ambiente invalida: ${details}`);
  }

  return result.data;
}

export function canUseLocalPglite(
  source: Record<string, string | undefined> = process.env,
): boolean {
  const env = parseServerEnv(source);
  if (env.DATABASE_URL) {
    return false;
  }
  if (env.ALLOW_LOCAL_PGLITE === 'true') {
    return true;
  }
  return env.NODE_ENV !== 'production';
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

const DEV_FALLBACK_AUTH_SECRET = 'local-dev-only-better-auth-secret-do-not-use-in-production-0001';

export function getAuthSecret(source: Record<string, string | undefined> = process.env): string {
  const env = parseServerEnv(source);
  if (env.BETTER_AUTH_SECRET) {
    return env.BETTER_AUTH_SECRET;
  }
  if (env.NODE_ENV === 'production' && env.ALLOW_LOCAL_PGLITE !== 'true') {
    throw new Error(
      'BETTER_AUTH_SECRET nao configurada em producao. Defina uma chave aleatoria de pelo menos 32 caracteres.',
    );
  }
  return DEV_FALLBACK_AUTH_SECRET;
}

export function getEnvDiagnostics(
  source: Record<string, string | undefined> = process.env,
): EnvDiagnostics {
  const publicEnv = parsePublicEnv(source);
  const serverEnv = parseServerEnv(source);
  const databaseDriver: EnvDiagnostics['databaseDriver'] = serverEnv.DATABASE_URL
    ? 'neon'
    : canUseLocalPglite(source)
      ? 'pglite_local'
      : 'unconfigured';

  return {
    nodeEnv: serverEnv.NODE_ENV,
    appUrl: publicEnv.NEXT_PUBLIC_APP_URL,
    databaseConfigured: Boolean(serverEnv.DATABASE_URL),
    databaseUnpooledConfigured: Boolean(serverEnv.DATABASE_URL_UNPOOLED),
    databaseDriver,
    authSecretConfigured: Boolean(serverEnv.BETTER_AUTH_SECRET),
  };
}
