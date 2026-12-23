import 'server-only';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { type AppDatabase, getDb } from '@/server/db';
import { systemMaintenance } from '@/server/db/schema';
import {
  createDefaultMaintenanceConfig,
  normalizeMaintenanceConfig,
  updateMaintenanceSchema,
  type SystemMaintenanceConfig,
  type UpdateMaintenanceInput,
} from './types';

const SINGLETON_ID = 'default';

export async function getMaintenanceConfig(dbArg?: AppDatabase): Promise<SystemMaintenanceConfig> {
  try {
    const db = dbArg ?? (await getDb());
    const rows = await db
      .select()
      .from(systemMaintenance)
      .where(eq(systemMaintenance.id, SINGLETON_ID))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return createDefaultMaintenanceConfig();
    }

    return normalizeMaintenanceConfig({
      globalMaintenance: row.globalMaintenance,
      globalMessage: row.globalMessage,
      sectionsMaintenance: row.sectionsMaintenance,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
    });
  } catch {
    return createDefaultMaintenanceConfig();
  }
}

export async function updateMaintenanceConfig(
  db: AppDatabase,
  adminUserId: string,
  rawInput: UpdateMaintenanceInput,
): Promise<SystemMaintenanceConfig> {
  const parsed = updateMaintenanceSchema.parse(rawInput);
  const now = new Date();

  const normalizedSections = {
    provas: {
      enabled: parsed.sections.provas.enabled,
      message: parsed.sections.provas.message || null,
    },
    adicionar_prova: {
      enabled: parsed.sections.adicionar_prova.enabled,
      message: parsed.sections.adicionar_prova.message || null,
    },
    questoes: {
      enabled: parsed.sections.questoes.enabled,
      message: parsed.sections.questoes.message || null,
    },
    desempenho: {
      enabled: parsed.sections.desempenho.enabled,
      message: parsed.sections.desempenho.message || null,
    },
    notas_corte: {
      enabled: parsed.sections.notas_corte.enabled,
      message: parsed.sections.notas_corte.message || null,
    },
  };

  await db
    .insert(systemMaintenance)
    .values({
      id: SINGLETON_ID,
      globalMaintenance: parsed.globalMaintenance,
      globalMessage: parsed.globalMessage || null,
      sectionsMaintenance: normalizedSections,
      updatedAt: now,
      updatedBy: adminUserId,
    })
    .onConflictDoUpdate({
      target: systemMaintenance.id,
      set: {
        globalMaintenance: parsed.globalMaintenance,
        globalMessage: parsed.globalMessage || null,
        sectionsMaintenance: normalizedSections,
        updatedAt: now,
        updatedBy: adminUserId,
      },
    });

  return getMaintenanceConfig(db);
}

export function createMaintenanceApiResponse(message: string, scope: 'GLOBAL' | 'SECTION') {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: scope === 'GLOBAL' ? 'MAINTENANCE_MODE' : 'SECTION_MAINTENANCE',
        message,
      },
    },
    {
      status: 503,
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}
