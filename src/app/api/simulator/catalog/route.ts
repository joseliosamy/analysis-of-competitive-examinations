import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleSimulatorApiError, simulatorOk } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'notas_corte' });
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const service = new CutoffSimulatorService(db);
    const [contests, userExams, importHistory] = await Promise.all([
      service.listContestsCatalog(auth.context.user.id),
      service.listUserExamsForSimulator(auth.context.user.id),
      service.listImportHistory(auth.context.user.id),
    ]);
    return simulatorOk({ contests, userExams, importHistory });
  } catch (err) {
    return handleSimulatorApiError(err);
  }
}
