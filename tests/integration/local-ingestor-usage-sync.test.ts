import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UsageTelemetryService } from '@/modules/usage/service';
import type { AppDatabase } from '@/server/db';
import * as schema from '@/server/db/schema';

describe('UsageTelemetryService.syncLocalIngestorGeminiUsage', () => {
  let pg: PGlite;
  let db: AppDatabase;
  let service: UsageTelemetryService;

  beforeAll(async () => {
    pg = new PGlite();
    db = drizzle(pg, { schema }) as unknown as AppDatabase;
    await migrate(drizzle(pg, { schema }), {
      migrationsFolder: path.resolve(process.cwd(), 'drizzle'),
    });
    service = new UsageTelemetryService(db);
  });

  afterAll(async () => {
    await pg.close();
  });

  it('sincroniza de forma idempotente o consumo Gemini do worker local e soma na cota diaria', async () => {
    const now = new Date('2026-12-28T02:15:00.000Z');

    // Simula 1 chamada web direta
    await db.insert(schema.integrationUsageEvents).values({
      provider: 'GEMINI',
      operation: 'AI_COMMENTARY',
      status: 'SUCCESS',
      requestsCount: 1,
      inputTokens: 500,
      outputTokens: 300,
      createdAt: now,
    });

    // Primeiro snapshot do worker local (16 req / 86937 tokens)
    const snap1 = {
      summary: {
        today_date_iso: '2026-12-28',
        today_requests_used: 16,
        today_tokens_estimated: 86937,
        today_circuit_open: false,
      },
    };
    await service.syncLocalIngestorGeminiUsage('SnyX-PC', snap1, now);
    // Reenvio identico (ex.: heartbeat seguinte) -> NAO pode duplicar
    await service.syncLocalIngestorGeminiUsage('SnyX-PC', snap1, now);

    let localRows = await db
      .select()
      .from(schema.integrationUsageEvents)
      .where(eq(schema.integrationUsageEvents.operation, 'LOCAL_INGESTOR_DAILY'));
    expect(localRows).toHaveLength(1);
    expect(localRows[0]?.requestsCount).toBe(16);
    expect(localRows[0]?.inputTokens).toBe(86937);

    let quota = await service.checkGeminiQuota(now);
    expect(quota.requestsToday).toBe(17); // 1 web + 16 worker local
    expect(quota.tokensToday).toBe(87737); // 800 web + 86937 worker local

    // Atualizacao no mesmo dia (20 req / 102000 tokens) -> atualiza a MESMA linha
    await service.syncLocalIngestorGeminiUsage(
      'SnyX-PC',
      {
        summary: {
          today_date_iso: '2026-12-28',
          today_requests_used: 20,
          today_tokens_estimated: 102000,
          today_circuit_open: false,
        },
      },
      now,
    );

    localRows = await db
      .select()
      .from(schema.integrationUsageEvents)
      .where(eq(schema.integrationUsageEvents.operation, 'LOCAL_INGESTOR_DAILY'));
    expect(localRows).toHaveLength(1);
    expect(localRows[0]?.requestsCount).toBe(20);
    expect(localRows[0]?.inputTokens).toBe(102000);

    quota = await service.checkGeminiQuota(now);
    expect(quota.requestsToday).toBe(21); // 1 web + 20 worker local
    expect(quota.tokensToday).toBe(102800);

    // Dia diferente cria uma nova linha sem sobrescrever a de hoje
    await service.syncLocalIngestorGeminiUsage(
      'SnyX-PC',
      {
        summary: {
          today_date_iso: '2026-12-27',
          today_requests_used: 5,
          today_tokens_estimated: 12000,
          today_circuit_open: false,
        },
      },
      now,
    );
    localRows = await db
      .select()
      .from(schema.integrationUsageEvents)
      .where(eq(schema.integrationUsageEvents.operation, 'LOCAL_INGESTOR_DAILY'));
    expect(localRows).toHaveLength(2);
  });
});
