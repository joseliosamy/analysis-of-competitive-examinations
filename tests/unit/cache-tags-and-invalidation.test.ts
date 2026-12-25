import { beforeEach, describe, expect, it, vi } from 'vitest';

const revalidateTagMock = vi.fn();
const unstableCacheMock = vi.fn(
  (fn: () => Promise<unknown>, _keyParts?: string[], _options?: unknown) => () => fn(),
);

vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
  unstable_cache: (fn: () => Promise<unknown>, keyParts: string[], options: unknown) =>
    unstableCacheMock(fn, keyParts, options),
}));

import {
  buildGlobalCacheKey,
  buildTenantCacheKey,
  CACHE_TAGS,
  cachedQuery,
  invalidateAdminUsageCache,
  invalidateMaintenanceCache,
  invalidateTaxonomyCache,
  invalidateTenantCutoffCache,
  invalidateTenantExamCache,
  invalidateTenantTaxonomyCache,
} from '@/lib/cache/tags';

describe('Camada padronizada de cache e invalidacao (Fase 2)', () => {
  beforeEach(() => {
    revalidateTagMock.mockClear();
    unstableCacheMock.mockClear();
  });

  it('isola rigorosamente tags e chaves entre tenants distintos e bloqueia tenantId vazio', () => {
    const tenantA = '11111111-1111-4111-8111-111111111111';
    const tenantB = '22222222-2222-4222-8222-222222222222';
    const examId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    expect(CACHE_TAGS.tenantExams(tenantA)).toBe(`tenant:${tenantA}:exams`);
    expect(CACHE_TAGS.tenantExams(tenantB)).toBe(`tenant:${tenantB}:exams`);
    expect(CACHE_TAGS.tenantExams(tenantA)).not.toBe(CACHE_TAGS.tenantExams(tenantB));

    expect(CACHE_TAGS.tenantExamDetail(tenantA, examId)).toBe(`tenant:${tenantA}:exam:${examId}`);
    expect(CACHE_TAGS.tenantExamDetail(tenantA, examId)).not.toBe(
      CACHE_TAGS.tenantExamDetail(tenantB, examId),
    );

    expect(CACHE_TAGS.tenantPerformance(tenantA)).not.toBe(CACHE_TAGS.tenantPerformance(tenantB));
    expect(CACHE_TAGS.tenantCutoffCatalog(tenantA)).not.toBe(
      CACHE_TAGS.tenantCutoffCatalog(tenantB),
    );
    expect(CACHE_TAGS.tenantTaxonomy(tenantA)).not.toBe(CACHE_TAGS.tenantTaxonomy(tenantB));

    expect(buildTenantCacheKey(tenantA, 'provas-list')).toEqual([
      'tenant',
      tenantA,
      'provas-list',
    ]);
    expect(buildTenantCacheKey(tenantA, 'provas-list')).not.toEqual(
      buildTenantCacheKey(tenantB, 'provas-list'),
    );
    expect(buildGlobalCacheKey('canonical-taxonomy')).toEqual(['global', 'canonical-taxonomy']);

    expect(() => CACHE_TAGS.tenantExams('')).toThrow();
    expect(() => CACHE_TAGS.tenantExams('   ')).toThrow();
    expect(() => CACHE_TAGS.tenantExamDetail(tenantA, '')).toThrow();
    expect(() => buildTenantCacheKey('', 'scope')).toThrow();
  });

  it('invalidateTenantExamCache invalida apenas tags do tenant afetado com expire: 0', () => {
    const tenantA = '11111111-1111-4111-8111-111111111111';
    const tenantB = '22222222-2222-4222-8222-222222222222';
    const examId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    invalidateTenantExamCache(tenantA, examId);

    expect(revalidateTagMock).toHaveBeenCalledTimes(4);
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:exams`, { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:performance`, { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:cutoff-catalog`, {
      expire: 0,
    });
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:exam:${examId}`, {
      expire: 0,
    });
    expect(
      revalidateTagMock.mock.calls.some((call) => String(call[0]).includes(tenantB)),
    ).toBe(false);
  });

  it('demais helpers invalidam exatamente as tags correspondentes', () => {
    const tenantA = '11111111-1111-4111-8111-111111111111';

    invalidateTenantCutoffCache(tenantA);
    expect(revalidateTagMock).toHaveBeenLastCalledWith(`tenant:${tenantA}:cutoff-catalog`, {
      expire: 0,
    });

    revalidateTagMock.mockClear();
    invalidateTenantTaxonomyCache(tenantA);
    expect(revalidateTagMock).toHaveBeenCalledTimes(3);
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:taxonomy`, { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:performance`, { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith(`tenant:${tenantA}:exams`, { expire: 0 });

    revalidateTagMock.mockClear();
    invalidateTaxonomyCache();
    expect(revalidateTagMock).toHaveBeenCalledWith('global:canonical-taxonomy', { expire: 0 });

    invalidateMaintenanceCache();
    expect(revalidateTagMock).toHaveBeenCalledWith('global:maintenance-config', { expire: 0 });

    invalidateAdminUsageCache();
    expect(revalidateTagMock).toHaveBeenCalledWith('global:admin-usage-summary', { expire: 0 });
  });

  it('cachedQuery executa e retorna os dados corretamente em ambiente Vitest', async () => {
    const result = await cachedQuery(
      async () => ({ items: [1, 2, 3], ok: true }),
      buildTenantCacheKey('tenant-x', 'demo'),
      { tags: [CACHE_TAGS.tenantExams('tenant-x')], revalidate: 60 },
    );

    expect(result).toEqual({ items: [1, 2, 3], ok: true });
  });
});
