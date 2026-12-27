import { sql, type SQL } from 'drizzle-orm';
import type { SphereValue } from '@/server/db/schema/notebooks';
import type { RegionFilterItem } from './schemas';

const ACCENT_SOURCE = 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ';
const ACCENT_TARGET = 'aaaaaaeeeeiiiiooooouuuucnyy';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

/**
 * Normaliza texto para comparacao case-insensitive e accent-insensitive.
 */
export function stripAccentsLower(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

/**
 * Expressao SQL portavel entre Neon PostgreSQL e PGlite (sem extensao `unaccent`).
 */
export function sqlAccentFold(expr: SQL): SQL {
  return sql`translate(lower(coalesce(${expr}, '')), ${ACCENT_SOURCE}, ${ACCENT_TARGET})`;
}

const BOARD_ALIAS_GROUPS: string[][] = [
  ['cebraspe', 'cespe', 'cebraspe (cespe)', 'cespe/cebraspe', 'cespe / cebraspe', 'cebraspe/cespe', 'cespe - cebraspe'],
  ['cesgranrio', 'fundacao cesgranrio', 'f. cesgranrio'],
  ['fgv', 'fundacao getulio vargas'],
  ['fcc', 'fundacao carlos chagas'],
  ['vunesp', 'fundacao vunesp'],
  ['instituto aocp', 'aocp'],
  ['instituto consulplan', 'consulplan'],
  ['ibfc', 'instituto brasileiro de formacao e capacitacao'],
  ['idecan', 'instituto de desenvolvimento educacional cultural e assistencial nacional'],
  ['quadrix', 'instituto quadrix'],
  ['iades', 'instituto americano de desenvolvimento'],
  ['fundatec', 'fundacao universidade empresa de tecnologia e ciencias'],
  ['fundep', 'gestao de concursos fundep', 'gestao concursos'],
  ['fepese', 'fundacao de estudos e pesquisas socioeconomicos'],
  ['ibam', 'instituto brasileiro de administracao municipal'],
  ['ibade', 'instituto brasileiro de apoio e desenvolvimento executivo'],
  ['upenet/iaupe', 'upenet', 'iaupe', 'upenet / iaupe'],
];

const BOARD_ALIAS_LOOKUP = new Map<string, string[]>();
for (const group of BOARD_ALIAS_GROUPS) {
  const foldedGroup = Array.from(new Set(group.map(stripAccentsLower)));
  for (const term of foldedGroup) {
    BOARD_ALIAS_LOOKUP.set(term, foldedGroup);
  }
}

/**
 * Expande bancas para cobrir aliases historicos/variações (ex.: CESPE <-> CEBRASPE,
 * Fundacao Cesgranrio <-> CESGRANRIO).
 */
export function expandBoardAliases(rawBoards: string[]): string[] {
  const result = new Set<string>();
  for (const raw of rawBoards) {
    const folded = stripAccentsLower(raw);
    if (!folded) continue;
    result.add(folded);
    const direct = BOARD_ALIAS_LOOKUP.get(folded);
    if (direct) {
      for (const alias of direct) result.add(alias);
    }
    // Se contiver o nome canonico de algum grupo (ex.: "banca cebraspe 2024"), expande o grupo tambem
    for (const [key, group] of BOARD_ALIAS_LOOKUP.entries()) {
      if (key.length >= 3 && (folded === key || folded.includes(key))) {
        for (const alias of group) result.add(alias);
      }
    }
  }
  return Array.from(result);
}

export interface NormalizedRegionFilter {
  sphere?: SphereValue;
  stateUf?: string;
  municipality?: string;
}

/**
 * Converte slug do catalogo ('federal', 'estadual', 'estadual-pb', 'municipal-sp', 'pb')
 * ou objeto estruturado em filtro normalizado de regiao.
 */
export function parseRegionFilterItem(item: RegionFilterItem): NormalizedRegionFilter | null {
  if (typeof item === 'object' && item !== null) {
    const sphere = item.sphere;
    const stateUf = item.stateUf?.trim().toUpperCase() || undefined;
    const municipality = item.municipality?.trim() || undefined;
    if (!sphere && !stateUf && !municipality) return null;
    return { sphere, stateUf, municipality };
  }

  const slug = stripAccentsLower(item).replace(/\s+/g, '-');
  if (!slug) return null;
  if (slug === 'federal') return { sphere: 'FEDERAL' };
  if (slug === 'estadual') return { sphere: 'ESTADUAL' };
  if (slug === 'municipal') return { sphere: 'MUNICIPAL' };

  const estadualMatch = /^estadual-([a-z]{2})$/.exec(slug);
  if (estadualMatch?.[1]) {
    return { sphere: 'ESTADUAL', stateUf: estadualMatch[1].toUpperCase() };
  }

  const municipalMatch = /^municipal-([a-z]{2})$/.exec(slug);
  if (municipalMatch?.[1]) {
    return { sphere: 'MUNICIPAL', stateUf: municipalMatch[1].toUpperCase() };
  }

  const ufOnlyMatch = /^([a-z]{2})$/.exec(slug);
  if (ufOnlyMatch?.[1]) {
    return { stateUf: ufOnlyMatch[1].toUpperCase() };
  }

  return { municipality: item.trim() };
}
