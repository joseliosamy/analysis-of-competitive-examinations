import { invalidateTenantCutoffCache } from '@/lib/cache/tags';
import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleSimulatorApiError, parseSimulatorJsonBody, simulatorOk } from '../../_helpers';

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const parsed = await parseSimulatorJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const db = await getDb();
    const result = await new CutoffSimulatorService(db).commitHistoricalImport(
      auth.context.user.id,
      parsed.body,
    );
    invalidateTenantCutoffCache(auth.context.user.id);
    return simulatorOk({ result });
  } catch (err) {
    return handleSimulatorApiError(err);
  }
}
