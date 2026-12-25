import { invalidateTenantTaxonomyCache } from '@/lib/cache/tags';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleTaxonomyRouteError, jsonOk, parseJsonBody } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const includeInactive = url.searchParams.get('includeInactive') !== 'false';
    const db = await getDb();
    const service = new TaxonomyService(db);
    const items = await service.listSubjects(auth.context.user.id, { includeInactive });
    return jsonOk({ subjects: items });
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const db = await getDb();
    const service = new TaxonomyService(db);
    const subject = await service.createSubject(auth.context.user.id, parsed.body);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    return jsonOk({ subject }, 201);
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}
