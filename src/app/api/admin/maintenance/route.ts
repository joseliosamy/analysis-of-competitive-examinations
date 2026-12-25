import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { invalidateMaintenanceCache } from '@/lib/cache/tags';
import { getMaintenanceConfig, updateMaintenanceConfig } from '@/modules/maintenance/service';
import type { UpdateMaintenanceInput } from '@/modules/maintenance/types';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const config = await getMaintenanceConfig(db);
  return NextResponse.json({ ok: true, data: { config } }, { status: 200, headers: NO_INDEX_HEADERS });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as UpdateMaintenanceInput;
    const db = await getDb();
    const config = await updateMaintenanceConfig(db, auth.context.user.id, body);
    invalidateMaintenanceCache();
    return NextResponse.json(
      { ok: true, data: { config } },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Configuração de manutenção inválida.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: false, error: { code: 'MAINTENANCE_UPDATE_ERROR', message: 'Não foi possível salvar as configurações.' } },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
