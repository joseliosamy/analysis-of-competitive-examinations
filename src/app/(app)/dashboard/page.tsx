import type { Metadata } from 'next';
import { DashboardWorkspace } from '@/components/dashboard/dashboard-workspace';
import { parseDashboardFiltersFromSearchParams } from '@/modules/analytics/schemas';
import { AnalyticsService } from '@/modules/analytics/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Dashboard de Desempenho',
};

export default async function ProtectedDashboardPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireUser('/dashboard');
  const rawSearchParams = await props.searchParams;

  let filters = {};
  try {
    filters = parseDashboardFiltersFromSearchParams(rawSearchParams);
  } catch {
    filters = {};
  }

  const db = await getDb();
  const initialData = await new AnalyticsService(db).getDashboardAnalytics(user.id, filters);

  return <DashboardWorkspace userName={user.name} initialData={initialData} />;
}
