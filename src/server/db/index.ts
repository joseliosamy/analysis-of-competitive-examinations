import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle as drizzleNeon, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from './schema';
import { canUseLocalPglite, parseServerEnv, requireDatabaseUrl } from '../env';

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

type GlobalDbState = {
  dbPromise?: Promise<AppDatabase>;
  neonPool?: Pool;
  neonDb?: NeonDatabase<typeof schema>;
};

const globalForDb = globalThis as unknown as GlobalDbState;

async function initLocalPgliteDb(dataDir?: string): Promise<PgliteDatabase<typeof schema>> {
  const [{ PGlite }, { drizzle: drizzlePglite }, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);

  const targetDir =
    dataDir ?? process.env.PGLITE_DATA_DIR ?? path.resolve(process.cwd(), '.data/pglite');
  if (targetDir !== 'memory://') {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const client = targetDir === 'memory://' ? new PGlite() : new PGlite(targetDir);
  const db = drizzlePglite(client, { schema });
  const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
  await migrate(db, { migrationsFolder });
  return db;
}

export async function getDb(): Promise<AppDatabase> {
  const env = parseServerEnv();

  if (process.env.FORCE_LOCAL_PGLITE === '1' && canUseLocalPglite()) {
    if (!globalForDb.dbPromise) {
      globalForDb.dbPromise = initLocalPgliteDb().then((db) => db as unknown as AppDatabase);
    }
    return globalForDb.dbPromise;
  }

  if (env.DATABASE_URL) {
    if (!globalForDb.neonDb) {
      const connectionString = requireDatabaseUrl();
      globalForDb.neonPool = new Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 20_000,
        connectionTimeoutMillis: 10_000,
      });
      globalForDb.neonDb = drizzleNeon(globalForDb.neonPool, { schema });
    }
    return globalForDb.neonDb as unknown as AppDatabase;
  }

  if (canUseLocalPglite()) {
    if (!globalForDb.dbPromise) {
      globalForDb.dbPromise = initLocalPgliteDb().then((db) => db as unknown as AppDatabase);
    }
    return globalForDb.dbPromise;
  }

  requireDatabaseUrl();
  throw new Error('Banco de dados nao configurado.');
}

export async function createIsolatedTestDatabase(): Promise<{
  db: PgliteDatabase<typeof schema>;
  close: () => Promise<void>;
}> {
  const [{ PGlite }, { drizzle: drizzlePglite }, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);

  const client = new PGlite();
  const db = drizzlePglite(client, { schema });
  const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
  await migrate(db, { migrationsFolder });

  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}

export async function withTransaction<T>(
  db: AppDatabase,
  callback: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => callback(tx as unknown as AppDatabase));
}

export interface DatabaseHealthResult {
  configured: boolean;
  connected: boolean;
  driver: 'neon' | 'pglite_local' | 'unconfigured';
  latencyMs: number | null;
  status: 'not_configured' | 'connected' | 'error';
}

export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  const env = parseServerEnv();
  const useLocal = canUseLocalPglite();

  if (!env.DATABASE_URL && !useLocal) {
    return {
      configured: false,
      connected: false,
      driver: 'unconfigured',
      latencyMs: null,
      status: 'not_configured',
    };
  }

  const driver = env.DATABASE_URL ? 'neon' : 'pglite_local';
  const startedAt = Date.now();
  try {
    const db = await getDb();
    await db.execute(sql`SELECT 1`);
    return {
      configured: Boolean(env.DATABASE_URL),
      connected: true,
      driver,
      latencyMs: Date.now() - startedAt,
      status: 'connected',
    };
  } catch {
    return {
      configured: Boolean(env.DATABASE_URL),
      connected: false,
      driver,
      latencyMs: Date.now() - startedAt,
      status: 'error',
    };
  }
}
