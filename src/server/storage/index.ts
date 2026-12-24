import 'server-only';
import { parseServerEnv } from '@/server/env';
import { LocalStorageProvider } from './local-provider';
import { R2StorageProvider } from './r2-provider';
import type { StorageProvider } from './types';

export * from './types';
export { LocalStorageProvider } from './local-provider';
export { R2StorageProvider } from './r2-provider';

export function getStorageProvider(
  source: Record<string, string | undefined> = process.env,
): StorageProvider {
  const env = parseServerEnv(source);
  const hasR2Creds = Boolean(
    env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME,
  );

  if (env.STORAGE_PROVIDER === 'R2' && hasR2Creds) {
    return new R2StorageProvider({
      accountId: env.R2_ACCOUNT_ID!,
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
      bucketName: env.R2_BUCKET_NAME!,
    });
  }

  return new LocalStorageProvider();
}

/**
 * Remove com seguranca arquivos temporarios (ex.: folha de respostas OMR apos commit/expiracao).
 */
export async function cleanupTemporaryObjects(
  provider: StorageProvider,
  keys: Array<string | null | undefined>,
): Promise<void> {
  for (const key of keys) {
    if (!key) continue;
    try {
      await provider.deleteObject(key);
    } catch {
      // Falha de limpeza nao deve abortar o commit principal
    }
  }
}
