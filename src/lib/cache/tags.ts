import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';

function assertNonEmptyTenantId(tenantId: string): string {
  const normalized = tenantId?.trim();
  if (!normalized) {
    throw new Error('tenantId obrigatorio para chaves e tags de cache isoladas por usuario.');
  }
  return normalized;
}

function assertNonEmptySegment(value: string, label: string): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error(`${label} obrigatorio para compor chave ou tag de cache.`);
  }
  return normalized;
}

/**
 * Tags centralizadas de cache.
 * Regra inegociavel: dados privados de usuario SEMPRE carregam `tenant:${tenantId}:...`.
 */
export const CACHE_TAGS = {
  tenantExams: (tenantId: string) => `tenant:${assertNonEmptyTenantId(tenantId)}:exams`,
  tenantExamDetail: (tenantId: string, examId: string) =>
    `tenant:${assertNonEmptyTenantId(tenantId)}:exam:${assertNonEmptySegment(examId, 'examId')}`,
  tenantPerformance: (tenantId: string) =>
    `tenant:${assertNonEmptyTenantId(tenantId)}:performance`,
  tenantPlatformPerformance: (tenantId: string) =>
    `tenant:${assertNonEmptyTenantId(tenantId)}:platform-performance`,
  tenantCutoffCatalog: (tenantId: string) =>
    `tenant:${assertNonEmptyTenantId(tenantId)}:cutoff-catalog`,
  tenantTaxonomy: (tenantId: string) => `tenant:${assertNonEmptyTenantId(tenantId)}:taxonomy`,
  tenantNotebooks: (tenantId: string) => `tenant:${assertNonEmptyTenantId(tenantId)}:notebooks`,
  canonicalTaxonomy: () => 'global:canonical-taxonomy',
  filterCatalog: () => 'global:filter-catalog',
  maintenanceConfig: () => 'global:maintenance-config',
  adminUsageSummary: () => 'global:admin-usage-summary',
} as const;

export function buildTenantCacheKey(tenantId: string, scope: string, ...parts: string[]): string[] {
  return [
    'tenant',
    assertNonEmptyTenantId(tenantId),
    assertNonEmptySegment(scope, 'scope'),
    ...parts.map((p) => p.trim()),
  ];
}

export function buildGlobalCacheKey(scope: string, ...parts: string[]): string[] {
  return ['global', assertNonEmptySegment(scope, 'scope'), ...parts.map((p) => p.trim())];
}

export interface CachedQueryOptions {
  tags: string[];
  revalidate: number | false;
}

/**
 * Wrapper seguro sobre `unstable_cache` (Next.js 16) com fallback direto em testes (Vitest)
 * ou quando executado fora de um contexto com `incrementalCache`.
 * IMPORTANTE: o callback `fn` deve retornar apenas dados serializaveis em JSON e nunca ler `headers()`/`cookies()`.
 */
export async function cachedQuery<T>(
  fn: () => Promise<T>,
  keyParts: string[],
  options: CachedQueryOptions,
): Promise<T> {
  if (process.env.VITEST === 'true') {
    return fn();
  }

  try {
    const runner = unstable_cache(fn, keyParts, {
      tags: options.tags,
      revalidate: options.revalidate,
    });
    return await runner();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('incrementalCache missing') ||
      msg.includes('static generation store') ||
      msg.includes('unstable_cache')
    ) {
      return fn();
    }
    throw err;
  }
}

/**
 * Invalida uma tag imediatamente no Next.js 16 (`{ expire: 0 }`) para evitar servir dados
 * obsoletos logo apos mutacoes disparadas por cliques do usuario.
 */
export function safeRevalidateTag(tag: string): void {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {
    // Ignora apenas quando chamado fora de um contexto de request/action do Next.js (ex.: scripts/testes).
  }
}

export function invalidateTenantExamCache(tenantId: string, examId?: string): void {
  safeRevalidateTag(CACHE_TAGS.tenantExams(tenantId));
  safeRevalidateTag(CACHE_TAGS.tenantPerformance(tenantId));
  safeRevalidateTag(CACHE_TAGS.tenantCutoffCatalog(tenantId));
  if (examId) {
    safeRevalidateTag(CACHE_TAGS.tenantExamDetail(tenantId, examId));
  }
}

export function invalidateTenantCutoffCache(tenantId: string): void {
  safeRevalidateTag(CACHE_TAGS.tenantCutoffCatalog(tenantId));
}

export function invalidateTenantTaxonomyCache(tenantId: string): void {
  safeRevalidateTag(CACHE_TAGS.tenantTaxonomy(tenantId));
  safeRevalidateTag(CACHE_TAGS.tenantPerformance(tenantId));
  safeRevalidateTag(CACHE_TAGS.tenantExams(tenantId));
}

export function invalidateTaxonomyCache(): void {
  safeRevalidateTag(CACHE_TAGS.canonicalTaxonomy());
}

export function invalidateFilterCatalogCache(): void {
  safeRevalidateTag(CACHE_TAGS.filterCatalog());
}

export function invalidateTenantNotebooksCache(tenantId: string): void {
  safeRevalidateTag(CACHE_TAGS.tenantNotebooks(tenantId));
  safeRevalidateTag(CACHE_TAGS.tenantPlatformPerformance(tenantId));
}

export function invalidateMaintenanceCache(): void {
  safeRevalidateTag(CACHE_TAGS.maintenanceConfig());
}

export function invalidateAdminUsageCache(): void {
  safeRevalidateTag(CACHE_TAGS.adminUsageSummary());
}
