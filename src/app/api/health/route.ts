import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/server/db';
import { getEnvDiagnostics } from '@/server/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  const env = getEnvDiagnostics();
  const database = await checkDatabaseHealth();

  const status = database.status === 'error' ? 'degraded' : 'ok';
  const httpStatus = database.status === 'error' ? 503 : 200;

  return NextResponse.json(
    {
      status,
      timestamp: new Date().toISOString(),
      environment: env.nodeEnv,
      checks: {
        app: 'ok',
        database: {
          configured: database.configured,
          driver: database.driver,
          status: database.status,
          latencyMs: database.latencyMs,
        },
        auth: {
          configured: env.authSecretConfigured,
        },
      },
    },
    {
      status: httpStatus,
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}
