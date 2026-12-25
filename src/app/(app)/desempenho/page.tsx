import type { Metadata } from 'next';
import { DesempenhoWorkspace } from '@/components/desempenho/desempenho-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { AnalyticsService } from '@/modules/analytics/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Desempenho — Concurso Analytics',
};

export default async function DesempenhoPage() {
  return measureServerOp('route:/desempenho', async () => {
    const [{ user }, db] = await Promise.all([requireUser('/desempenho'), getDb()]);
    const service = new AnalyticsService(db);
    const initialData = await service.getDashboardAnalytics(user.id, {});

    return <DesempenhoWorkspace initialData={initialData} />;
  });
}
