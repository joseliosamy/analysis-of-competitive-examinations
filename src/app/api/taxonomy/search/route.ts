import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleTaxonomyRouteError, jsonOk } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') ?? '';
    const includeInactive = url.searchParams.get('includeInactive') !== 'false';
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) : 30;

    if (!q.trim()) {
      return jsonOk({ results: [] });
    }

    const db = await getDb();
    const service = new TaxonomyService(db);
    const results = await service.searchTaxonomy(auth.context.user.id, {
      q,
      includeInactive,
      limit: Number.isFinite(limit) ? limit : 30,
    });
    return jsonOk({ results });
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}
