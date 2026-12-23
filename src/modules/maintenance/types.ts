import { z } from 'zod';

export type UserRole = 'USER' | 'ADMIN';

export const MAINTENANCE_SECTIONS = [
  'provas',
  'adicionar_prova',
  'questoes',
  'desempenho',
  'notas_corte',
] as const;

export type MaintenanceSectionKey = (typeof MAINTENANCE_SECTIONS)[number];

export interface MaintenanceSectionMeta {
  key: MaintenanceSectionKey;
  label: string;
  route: string;
  description: string;
}

export const MAINTENANCE_SECTION_LIST: MaintenanceSectionMeta[] = [
  {
    key: 'provas',
    label: 'Minhas Provas',
    route: '/provas',
    description: 'Listagem, detalhes, gabarito e resultado das provas realizadas.',
  },
  {
    key: 'adicionar_prova',
    label: 'Adicionar Prova',
    route: '/provas/nova',
    description: 'Importação e conferência de novas provas (JSON v1.0 / v2.0).',
  },
  {
    key: 'questoes',
    label: 'Banco de Questões',
    route: '/questoes',
    description: 'Prática e resolução no banco compartilhado de questões.',
  },
  {
    key: 'desempenho',
    label: 'Desempenho',
    route: '/desempenho',
    description: 'Painel de indicadores, radar de matérias e evolução histórica.',
  },
  {
    key: 'notas_corte',
    label: 'Notas de Corte',
    route: '/notas-de-corte',
    description: 'Consulta e comparação com notas de corte históricas.',
  },
];

export interface SectionMaintenanceState {
  enabled: boolean;
  message: string | null;
}

export type SectionsMaintenanceMap = Record<MaintenanceSectionKey, SectionMaintenanceState>;

export interface SystemMaintenanceConfig {
  globalMaintenance: boolean;
  globalMessage: string | null;
  sections: SectionsMaintenanceMap;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_GLOBAL_MAINTENANCE_MESSAGE =
  'O Concurso Analytics está passando por uma manutenção programada para melhorias. Voltaremos em breve.';

export const DEFAULT_SECTION_MAINTENANCE_MESSAGE =
  'Esta funcionalidade está temporariamente em manutenção. As demais áreas continuam disponíveis normalmente.';

export function createEmptySectionsMaintenance(): SectionsMaintenanceMap {
  return {
    provas: { enabled: false, message: null },
    adicionar_prova: { enabled: false, message: null },
    questoes: { enabled: false, message: null },
    desempenho: { enabled: false, message: null },
    notas_corte: { enabled: false, message: null },
  };
}

export function createDefaultMaintenanceConfig(): SystemMaintenanceConfig {
  return {
    globalMaintenance: false,
    globalMessage: null,
    sections: createEmptySectionsMaintenance(),
    updatedAt: null,
    updatedBy: null,
  };
}

export function normalizeMaintenanceConfig(raw?: {
  globalMaintenance?: boolean | null;
  globalMessage?: string | null;
  sectionsMaintenance?: Partial<
    Record<string, { enabled?: boolean; message?: string | null }>
  > | null;
  updatedAt?: Date | string | null;
  updatedBy?: string | null;
}): SystemMaintenanceConfig {
  const sections = createEmptySectionsMaintenance();
  const rawSections = raw?.sectionsMaintenance ?? {};

  for (const key of MAINTENANCE_SECTIONS) {
    const entry = rawSections[key];
    if (entry && typeof entry === 'object') {
      sections[key] = {
        enabled: Boolean(entry.enabled),
        message:
          typeof entry.message === 'string' && entry.message.trim().length > 0
            ? entry.message.trim()
            : null,
      };
    }
  }

  return {
    globalMaintenance: Boolean(raw?.globalMaintenance),
    globalMessage:
      typeof raw?.globalMessage === 'string' && raw.globalMessage.trim().length > 0
        ? raw.globalMessage.trim()
        : null,
    sections,
    updatedAt:
      raw?.updatedAt instanceof Date
        ? raw.updatedAt.toISOString()
        : typeof raw?.updatedAt === 'string'
          ? raw.updatedAt
          : null,
    updatedBy: raw?.updatedBy ?? null,
  };
}

const sectionItemSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(400).nullable().optional(),
});

export const updateMaintenanceSchema = z.object({
  globalMaintenance: z.boolean(),
  globalMessage: z.string().trim().max(500).nullable().optional(),
  sections: z.object({
    provas: sectionItemSchema,
    adicionar_prova: sectionItemSchema,
    questoes: sectionItemSchema,
    desempenho: sectionItemSchema,
    notas_corte: sectionItemSchema,
  }),
});

export type UpdateMaintenanceInput = z.infer<typeof updateMaintenanceSchema>;

export function canRegisterDuringMaintenance(config: SystemMaintenanceConfig): boolean {
  return !config.globalMaintenance;
}

export function canLoginDuringMaintenance(
  config: SystemMaintenanceConfig,
  userRole: UserRole | null | undefined,
): boolean {
  if (!config.globalMaintenance) return true;
  return userRole === 'ADMIN';
}

export function isSectionUnderMaintenance(
  config: SystemMaintenanceConfig,
  section: MaintenanceSectionKey,
): boolean {
  return Boolean(config.sections[section]?.enabled);
}

export type MaintenanceAccessDecision =
  | { blocked: false; adminBypassScope: 'GLOBAL' | 'SECTION' | null; message: string | null }
  | { blocked: true; scope: 'GLOBAL' | 'SECTION'; message: string };

export function evaluateMaintenanceAccess(
  config: SystemMaintenanceConfig,
  userRole: UserRole,
  section?: MaintenanceSectionKey,
): MaintenanceAccessDecision {
  if (config.globalMaintenance) {
    const msg = config.globalMessage || DEFAULT_GLOBAL_MAINTENANCE_MESSAGE;
    if (userRole === 'ADMIN') {
      return { blocked: false, adminBypassScope: 'GLOBAL', message: msg };
    }
    return { blocked: true, scope: 'GLOBAL', message: msg };
  }

  if (section && config.sections[section]?.enabled) {
    const msg = config.sections[section].message || DEFAULT_SECTION_MAINTENANCE_MESSAGE;
    if (userRole === 'ADMIN') {
      return { blocked: false, adminBypassScope: 'SECTION', message: msg };
    }
    return { blocked: true, scope: 'SECTION', message: msg };
  }

  return { blocked: false, adminBypassScope: null, message: null };
}
