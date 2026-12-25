import 'server-only';
import { createHash } from 'node:crypto';
import { gte, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import { pageAccessEvents } from '@/server/db/schema';
import {
  ACCESS_WINDOW_OPTIONS,
  type AccessSeriesPointDto,
  type AccessTopPageDto,
  type AccessWindowKey,
  type AccessWindowOption,
  type AdminAccessSummaryDto,
} from './access-types';

const UUID_SEGMENT_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_RE = /^\d+$/;
const LONG_TOKEN_SEGMENT_RE = /^[a-zA-Z0-9_-]{24,}$/;
const STATIC_ASSET_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|eot|json|xml|txt|pdf)$/i;

const IGNORED_PREFIXES = ['/api', '/_next', '/favicon', '/robots.txt', '/sitemap.xml'];

/**
 * Normaliza o pathname de um acesso de página para evitar explosão de cardinalidade
 * e impedir armazenamento de query strings sensíveis ou rotas técnicas.
 */
export function normalizeAccessPath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  // Remove protocolo/origem se vier URL completa, query string e hash
  let pathname = trimmed;
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      return null;
    }
  }
  pathname = pathname.split('?')[0]?.split('#')[0] ?? '';
  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }

  // Colapsa barras duplicadas e remove barra final (exceto raiz)
  pathname = pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  const lower = pathname.toLowerCase();
  if (IGNORED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))) {
    return null;
  }
  if (STATIC_ASSET_RE.test(lower)) {
    return null;
  }

  const segments = pathname.split('/').filter(Boolean);
  const normalizedSegments = segments.map((seg) => {
    if (UUID_SEGMENT_RE.test(seg) || NUMERIC_SEGMENT_RE.test(seg) || LONG_TOKEN_SEGMENT_RE.test(seg)) {
      return '[id]';
    }
    return seg;
  });

  const result = normalizedSegments.length === 0 ? '/' : `/${normalizedSegments.join('/')}`;
  return result.slice(0, 160);
}

/**
 * Gera chave anônima curta (SHA-256 truncado) sem armazenar IP bruto.
 */
export function buildAnonymousVisitorKey(input: {
  userId?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  clientKey?: string | null;
}): string {
  if (input.userId) {
    const hash = createHash('sha256').update(`u:${input.userId}`).digest('hex').slice(0, 32);
    return `u_${hash}`;
  }
  const seed = `${input.clientKey ?? ''}|${input.clientIp ?? 'anon'}|${input.userAgent ?? 'ua'}`;
  const hash = createHash('sha256').update(seed).digest('hex').slice(0, 32);
  return `v_${hash}`;
}

function getWindowOption(window: AccessWindowKey): AccessWindowOption {
  return (
    ACCESS_WINDOW_OPTIONS.find((opt) => opt.key === window) ?? ACCESS_WINDOW_OPTIONS[3]!
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const MONTH_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function formatBucketLabel(date: Date, unit: AccessWindowOption['bucketUnit']): string {
  if (unit === '5m' || unit === 'hour') {
    return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
  }
  if (unit === 'day') {
    return `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}`;
  }
  const monthLabel = MONTH_PT[date.getUTCMonth()] ?? 'Mês';
  return `${monthLabel}/${String(date.getUTCFullYear()).slice(-2)}`;
}

function buildExpectedBuckets(
  now: Date,
  opt: AccessWindowOption,
): Array<{ key: number; date: Date; label: string }> {
  const buckets: Array<{ key: number; date: Date; label: string }> = [];

  if (opt.bucketUnit === '5m') {
    const stepMs = 5 * 60 * 1000;
    const count = opt.key === '30m' ? 6 : 12;
    const endAligned = Math.floor(now.getTime() / stepMs) * stepMs;
    const startAligned = endAligned - (count - 1) * stepMs;
    for (let i = 0; i < count; i += 1) {
      const ts = startAligned + i * stepMs;
      const d = new Date(ts);
      buckets.push({ key: Math.floor(ts / 1000), date: d, label: formatBucketLabel(d, '5m') });
    }
    return buckets;
  }

  if (opt.bucketUnit === 'hour') {
    const stepMs = 60 * 60 * 1000;
    const count = opt.key === '12h' ? 12 : 24;
    const endAligned = Math.floor(now.getTime() / stepMs) * stepMs;
    const startAligned = endAligned - (count - 1) * stepMs;
    for (let i = 0; i < count; i += 1) {
      const ts = startAligned + i * stepMs;
      const d = new Date(ts);
      buckets.push({ key: Math.floor(ts / 1000), date: d, label: formatBucketLabel(d, 'hour') });
    }
    return buckets;
  }

  if (opt.bucketUnit === 'day') {
    const stepMs = 24 * 60 * 60 * 1000;
    const count = opt.key === '7d' ? 7 : 30;
    const endAligned = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const startAligned = endAligned - (count - 1) * stepMs;
    for (let i = 0; i < count; i += 1) {
      const ts = startAligned + i * stepMs;
      const d = new Date(ts);
      buckets.push({ key: Math.floor(ts / 1000), date: d, label: formatBucketLabel(d, 'day') });
    }
    return buckets;
  }

  // Monthly (12 meses terminando no mês atual)
  const endYear = now.getUTCFullYear();
  const endMonth = now.getUTCMonth();
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(endYear, endMonth - i, 1));
    buckets.push({
      key: Math.floor(d.getTime() / 1000),
      date: d,
      label: formatBucketLabel(d, 'month'),
    });
  }
  return buckets;
}

export class PageAccessService {
  constructor(private readonly db: AppDatabase) {}

  async recordAccess(input: {
    path: string;
    userId?: string | null;
    visitorKey: string;
    createdAt?: Date;
  }): Promise<boolean> {
    const normalized = normalizeAccessPath(input.path);
    if (!normalized) return false;

    try {
      await this.db.insert(pageAccessEvents).values({
        path: normalized,
        userId: input.userId ?? null,
        visitorKey: input.visitorKey.slice(0, 64),
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      });
      return true;
    } catch {
      // Telemetria 100% non-blocking: nunca interrompe o fluxo principal
      return false;
    }
  }

  async getAdminAccessSummary(
    window: AccessWindowKey,
    nowInput?: Date,
  ): Promise<AdminAccessSummaryDto> {
    const now = nowInput ?? new Date();
    const opt = getWindowOption(window);
    const windowStart = new Date(now.getTime() - opt.durationMs);
    const prevWindowStart = new Date(windowStart.getTime() - opt.durationMs);

    const bucketExpr =
      opt.bucketUnit === '5m'
        ? sql<number>`(FLOOR(EXTRACT(EPOCH FROM ${pageAccessEvents.createdAt}) / 300) * 300)::bigint`
        : opt.bucketUnit === 'hour'
          ? sql<number>`EXTRACT(EPOCH FROM DATE_TRUNC('hour', ${pageAccessEvents.createdAt} AT TIME ZONE 'UTC'))::bigint`
          : opt.bucketUnit === 'day'
            ? sql<number>`EXTRACT(EPOCH FROM DATE_TRUNC('day', ${pageAccessEvents.createdAt} AT TIME ZONE 'UTC'))::bigint`
            : sql<number>`EXTRACT(EPOCH FROM DATE_TRUNC('month', ${pageAccessEvents.createdAt} AT TIME ZONE 'UTC'))::bigint`;

    const [totalsRows, topPagesRows, seriesRows] = await Promise.all([
      this.db
        .select({
          totalAccesses: sql<number>`COUNT(*) FILTER (WHERE ${pageAccessEvents.createdAt} >= ${windowStart} AND ${pageAccessEvents.createdAt} <= ${now})::int`,
          uniqueVisitors: sql<number>`COUNT(DISTINCT COALESCE(${pageAccessEvents.userId}::text, ${pageAccessEvents.visitorKey})) FILTER (WHERE ${pageAccessEvents.createdAt} >= ${windowStart} AND ${pageAccessEvents.createdAt} <= ${now})::int`,
          previousPeriodAccesses: sql<number>`COUNT(*) FILTER (WHERE ${pageAccessEvents.createdAt} >= ${prevWindowStart} AND ${pageAccessEvents.createdAt} < ${windowStart})::int`,
        })
        .from(pageAccessEvents)
        .where(gte(pageAccessEvents.createdAt, prevWindowStart)),

      this.db
        .select({
          path: pageAccessEvents.path,
          count: sql<number>`COUNT(*)::int`,
          uniqueVisitors: sql<number>`COUNT(DISTINCT COALESCE(${pageAccessEvents.userId}::text, ${pageAccessEvents.visitorKey}))::int`,
        })
        .from(pageAccessEvents)
        .where(
          sql`${pageAccessEvents.createdAt} >= ${windowStart} AND ${pageAccessEvents.createdAt} <= ${now}`,
        )
        .groupBy(pageAccessEvents.path)
        .orderBy(sql`COUNT(*) DESC`, pageAccessEvents.path)
        .limit(10),

      this.db
        .select({
          bucketEpoch: bucketExpr,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(pageAccessEvents)
        .where(
          sql`${pageAccessEvents.createdAt} >= ${windowStart} AND ${pageAccessEvents.createdAt} <= ${now}`,
        )
        .groupBy(bucketExpr)
        .orderBy(bucketExpr),
    ]);

    const totalAccesses = Number(totalsRows[0]?.totalAccesses ?? 0);
    const uniqueVisitors = Number(totalsRows[0]?.uniqueVisitors ?? 0);
    const previousPeriodAccesses = Number(totalsRows[0]?.previousPeriodAccesses ?? 0);

    const changePct =
      previousPeriodAccesses > 0
        ? Math.round(((totalAccesses - previousPeriodAccesses) / previousPeriodAccesses) * 1000) /
          10
        : null;

    const topPages: AccessTopPageDto[] = topPagesRows.map((row) => {
      const count = Number(row.count);
      return {
        path: row.path,
        count,
        uniqueVisitors: Number(row.uniqueVisitors),
        sharePct: totalAccesses > 0 ? Math.round((count / totalAccesses) * 1000) / 10 : 0,
      };
    });

    const seriesMap = new Map<number, number>();
    for (const row of seriesRows) {
      seriesMap.set(Number(row.bucketEpoch), Number(row.count));
    }

    const expectedBuckets = buildExpectedBuckets(now, opt);
    const series: AccessSeriesPointDto[] = expectedBuckets.map((b) => ({
      bucketStartIso: b.date.toISOString(),
      label: b.label,
      count: seriesMap.get(b.key) ?? 0,
    }));

    // Calcula média adaptativa conforme a janela selecionada
    const averageRate =
      opt.key === '30m' || opt.key === '1h'
        ? {
            value:
              Math.round((totalAccesses / (opt.durationMs / (60 * 1000))) * 10) / 10,
            unitLabel: 'acessos/min',
          }
        : opt.key === '12h' || opt.key === '1d'
          ? {
              value:
                Math.round((totalAccesses / (opt.durationMs / (60 * 60 * 1000))) * 10) / 10,
              unitLabel: 'acessos/hora',
            }
          : {
              value:
                Math.round((totalAccesses / (opt.durationMs / (24 * 60 * 60 * 1000))) * 10) / 10,
              unitLabel: 'acessos/dia',
            };

    return {
      window: opt.key,
      windowLabel: opt.label,
      comparisonLabel: opt.comparisonLabel,
      generatedAtIso: now.toISOString(),
      totalAccesses,
      uniqueVisitors,
      previousPeriodAccesses,
      changePct,
      averageRate,
      topPage: topPages[0] ?? null,
      series,
      topPages,
    };
  }
}
