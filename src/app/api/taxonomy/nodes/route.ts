import { invalidateTenantTaxonomyCache } from '@/lib/cache/tags';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleTaxonomyRouteError, jsonOk, parseJsonBody } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const db = await getDb();
    const service = new TaxonomyService(db);
    const node = await service.createTopicNode(auth.context.user.id, parsed.body);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    return jsonOk({ node }, 201);
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}
