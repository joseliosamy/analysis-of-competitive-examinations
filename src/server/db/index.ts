import 'server-only';
import { Pool } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import * as schema from './schema';
import { parseServerEnv, requireDatabaseUrl } from '../env';

export type AppDatabase = NeonDatabase<typeof schema>;

let cachedPool: Pool | null = null;
let cachedDb: AppDatabase | null = null;

export function getDb(): AppDatabase {
  if (cachedDb) {
    return cachedDb;
  }

  const connectionString = requireDatabaseUrl();
  cachedPool = new Pool({ connectionString });
  cachedDb = drizzle(cachedPool, { schema });

  return cachedDb;
}

export interface DatabaseHealthResult {
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  status: 'not_configured' | 'connected' | 'error';
}

export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  const env = parseServerEnv();

  if (!env.DATABASE_URL) {
    return {
      configured: false,
      connected: false,
      latencyMs: null,
      status: 'not_configured',
    };
  }

  const startedAt = Date.now();
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return {
      configured: true,
      connected: true,
      latencyMs: Date.now() - startedAt,
      status: 'connected',
    };
  } catch {
    return {
      configured: true,
      connected: false,
      latencyMs: Date.now() - startedAt,
      status: 'error',
    };
  }
}
