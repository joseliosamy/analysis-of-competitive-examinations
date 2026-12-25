import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBatchedClassification } from '@/modules/processing/classifier/batch-runner';
import { UsageTelemetryService } from '@/modules/usage/service';
import { estimateRenderActiveHours } from '@/modules/usage/types';
import { createIsolatedTestDatabase } from '@/server/db';
import { auditEvents, processingJobs, users } from '@/server/db/schema';
import { seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';

describe('Painel de Consumo e Limites (/admin) — Telemetria, Cache, Render 15m e Circuit Breaker', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let adminId: string;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [admin] = await handle.db
      .insert(users)
      .values({ name: 'Admin Usage', email: 'admin-usage@example.com', role: 'ADMIN' })
      .returning();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'User Usage', email: 'user-usage@example.com', role: 'USER' })
      .returning();
    adminId = admin!.id;
    userId = u!.id;
    await seedCanonicalTaxonomy(handle.db);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('estima corretamente horas ativas do Render com janela de spin-down de 15 min', () => {
    const base = Date.UTC(2026, 11, 24, 12, 0, 0);
    // 2 chamadas com 5 min de diferenca -> 1 bloco de 20 min; + 1 chamada 1 hora depois -> +15 min = 35 min (~0.58 h)
    const hours = estimateRenderActiveHours(
      [new Date(base), new Date(base + 5 * 60_000), new Date(base + 60 * 60_000)],
      15,
    );
    expect(hours).toBeCloseTo(0.58, 2);
    expect(estimateRenderActiveHours([], 15)).toBe(0);
  });

  it('agrega eventos de Gemini/R2/Render, economia de cache e grava audit_events ao atualizar limites', async () => {
    const svc = new UsageTelemetryService(handle.db);

    await svc.recordEvent({
      provider: 'GEMINI',
      operation: 'CLASSIFY_BATCH',
      status: 'SUCCESS',
      inputTokens: 1200,
      outputTokens: 300,
      durationMs: 800,
    });
    await svc.recordEvent({
      provider: 'GEMINI',
      operation: 'CACHE_HIT',
      status: 'SUCCESS',
    });
    await svc.recordEvent({
      provider: 'R2',
      operation: 'PUT_OBJECT',
      bytesDelta: 2 * 1024 * 1024,
    });
    await svc.recordEvent({
      provider: 'R2',
      operation: 'DELETE_OBJECT',
      bytesDelta: -1 * 1024 * 1024,
    });
    await svc.recordEvent({
      provider: 'R2',
      operation: 'GET_OBJECT',
    });
    await svc.recordEvent({
      provider: 'RENDER',
      operation: 'EXTRACT_EXAM',
      durationMs: 2500,
    });

    const summary = await svc.getDashboardSummary(30);
    expect(summary.gemini.requestsToday).toBe(1);
    expect(summary.gemini.tokensToday).toBe(1500);
    expect(summary.gemini.cacheHitsCount).toBe(1);
    expect(summary.gemini.estimatedSavedRequests).toBeGreaterThan(0);
    expect(summary.r2.storageUsedMb).toBe(1);
    expect(summary.r2.classACountMonth).toBe(1);
    expect(summary.r2.classBCountMonth).toBe(1);
    expect(summary.render.extractionsInPeriod).toBe(1);
    expect(summary.render.avgDurationMs).toBe(2500);
    expect(summary.dailySeries).toHaveLength(30);

    // Atualiza limites e confirma auditoria
    const updatedLimits = await svc.updateLimitsConfig(adminId, {
      geminiDailyRequestLimit: 10,
      geminiCircuitBreakerPct: 90,
      geminiCircuitBreakerEnabled: true,
    });
    expect(updatedLimits.geminiDailyRequestLimit).toBe(10);

    const audits = await handle.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, adminId));
    expect(audits.some((a) => a.action === 'INTEGRATION_LIMITS_UPDATED')).toBe(true);
  });

  it('aciona circuit breaker do Gemini ao atingir percentual configurado sem perder progresso salvo', async () => {
    const svc = new UsageTelemetryService(handle.db);
    // Limite diario = 10, trava = 90% (9 reqs). Ja temos 1 req gravada -> grava mais 8 para atingir 90%
    for (let i = 0; i < 8; i += 1) {
      await svc.recordEvent({
        provider: 'GEMINI',
        operation: 'CLASSIFY_BATCH',
        status: 'SUCCESS',
      });
    }

    const quota = await svc.checkGeminiQuota();
    expect(quota.allowed).toBe(false);
    expect(quota.requestsToday).toBe(9);

    const [job] = await handle.db
      .insert(processingJobs)
      .values({
        userId,
        status: 'CLASSIFYING',
        answerInputMode: 'MANUAL',
      })
      .returning();

    let geminiCalls = 0;
    const outcome = await runBatchedClassification(
      handle.db,
      job!.id,
      {
        schema_version: '2.0',
        prompt_version: '2.0.1',
        exam: { title: 'Circuit Breaker Test', evaluation_mode: 'TRUE_FALSE' },
        booklets: [],
        documents: [],
        materials: [],
        taxonomies: [],
        questions: [
          {
            n: 1,
            t: 'TRUE_FALSE',
            s: 'Enunciado teste para circuit breaker do Gemini.',
            m: [],
            c: [],
            g: { status: 'FINAL', value: 'TRUE' },
            u: { status: 'ANSWERED', value: 'TRUE' },
          },
        ],
        validation: {
          expected_questions: 1,
          extracted_questions: 1,
          missing_numbers: [],
          duplicated_numbers: [],
          unresolved_answers: [],
          unresolved_classifications: [1],
          review_required: [],
        },
      },
      {
        providerName: 'gemini',
        modelName: 'gemini-3.5-flash-lite',
        classifyBatch: async () => {
          geminiCalls += 1;
          return { provider: 'gemini', model: 'gemini-3.5-flash-lite', items: [] };
        },
      },
    );

    expect(geminiCalls).toBe(0);
    expect(outcome.completed).toBe(false);
    expect(outcome.pausedReason).toContain('trava de segurança');
  });
});
