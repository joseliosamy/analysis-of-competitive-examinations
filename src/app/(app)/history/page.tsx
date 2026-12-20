import type { Metadata } from 'next';
import { HistoryWorkspace } from '@/components/history/history-workspace';
import { parseHistoryFiltersFromSearchParams } from '@/modules/history/schemas';
import { HistoryService } from '@/modules/history/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Histórico, Comparação e Evolução',
};

export default async function HistoryPage(context: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireUser('/history');
  const rawParams = await context.searchParams;
  const db = await getDb();
  const service = new HistoryService(db);

  let overview;
  try {
    const parsedFilters = parseHistoryFiltersFromSearchParams(rawParams);
    overview = await service.getHistoryOverview(user.id, parsedFilters);
  } catch {
    overview = await service.getHistoryOverview(user.id, {});
  }

  return <HistoryWorkspace initialOverview={overview} />;
}
