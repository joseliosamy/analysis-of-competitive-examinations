import { invalidateTenantTaxonomyCache } from '@/lib/cache/tags';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleTaxonomyRouteError, jsonOk, parseJsonBody } from '../../_helpers';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { id } = await context.params;
    const db = await getDb();
    const service = new TaxonomyService(db);
    const subject = await service.updateSubject(auth.context.user.id, id, parsed.body);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    return jsonOk({ subject });
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const db = await getDb();
    const service = new TaxonomyService(db);
    const result = await service.deleteSubject(auth.context.user.id, id);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    return jsonOk(result);
  } catch (error) {
    return handleTaxonomyRouteError(error);
  }
}
