import type { Metadata } from 'next';
import { DesempenhoWorkspace } from '@/components/desempenho/desempenho-workspace';
import { AnalyticsService } from '@/modules/analytics/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Desempenho — Concurso Analytics',
};

export default async function DesempenhoPage() {
  const { user } = await requireUser('/desempenho');
  const db = await getDb();
  const service = new AnalyticsService(db);
  const initialData = await service.getDashboardAnalytics(user.id, {});

  return <DesempenhoWorkspace initialData={initialData} />;
}
