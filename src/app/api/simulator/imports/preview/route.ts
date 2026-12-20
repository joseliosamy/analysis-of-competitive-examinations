import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleSimulatorApiError, parseSimulatorJsonBody, simulatorOk } from '../../_helpers';

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const parsed = await parseSimulatorJsonBody(request);
  if (!parsed.ok) return parsed.response;

  const rawJson =
    typeof parsed.body === 'object' &&
    parsed.body !== null &&
    'rawJson' in parsed.body &&
    typeof (parsed.body as Record<string, unknown>).rawJson === 'string'
      ? ((parsed.body as Record<string, unknown>).rawJson as string)
      : '';

  try {
    const db = await getDb();
    const preview = await new CutoffSimulatorService(db).previewHistoricalImport(
      auth.context.user.id,
      rawJson,
    );
    return simulatorOk({ preview });
  } catch (err) {
    return handleSimulatorApiError(err);
  }
}
