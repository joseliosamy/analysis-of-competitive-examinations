export const ACCESS_WINDOWS = ['30m', '1h', '12h', '1d', '7d', '30d', '365d'] as const;
export type AccessWindowKey = (typeof ACCESS_WINDOWS)[number];

export interface AccessWindowOption {
  key: AccessWindowKey;
  label: string;
  comparisonLabel: string;
  durationMs: number;
  bucketUnit: '5m' | 'hour' | 'day' | 'month';
}

export const ACCESS_WINDOW_OPTIONS: readonly AccessWindowOption[] = [
  {
    key: '30m',
    label: '30 min',
    comparisonLabel: '30 min anteriores',
    durationMs: 30 * 60 * 1000,
    bucketUnit: '5m',
  },
  {
    key: '1h',
    label: '1 hora',
    comparisonLabel: '1h anterior',
    durationMs: 60 * 60 * 1000,
    bucketUnit: '5m',
  },
  {
    key: '12h',
    label: '12h',
    comparisonLabel: '12h anteriores',
    durationMs: 12 * 60 * 60 * 1000,
    bucketUnit: 'hour',
  },
  {
    key: '1d',
    label: '1 dia',
    comparisonLabel: '24h anteriores',
    durationMs: 24 * 60 * 60 * 1000,
    bucketUnit: 'hour',
  },
  {
    key: '7d',
    label: '7 dias',
    comparisonLabel: '7 dias anteriores',
    durationMs: 7 * 24 * 60 * 60 * 1000,
    bucketUnit: 'day',
  },
  {
    key: '30d',
    label: '30 dias',
    comparisonLabel: '30 dias anteriores',
    durationMs: 30 * 24 * 60 * 60 * 1000,
    bucketUnit: 'day',
  },
  {
    key: '365d',
    label: '365 dias',
    comparisonLabel: '365 dias anteriores',
    durationMs: 365 * 24 * 60 * 60 * 1000,
    bucketUnit: 'month',
  },
] as const;

export function isAccessWindowKey(value: string | null | undefined): value is AccessWindowKey {
  if (!value) return false;
  return (ACCESS_WINDOWS as readonly string[]).includes(value);
}

export interface AccessSeriesPointDto {
  bucketStartIso: string;
  label: string;
  count: number;
}

export interface AccessTopPageDto {
  path: string;
  count: number;
  uniqueVisitors: number;
  sharePct: number;
}

export interface AdminAccessSummaryDto {
  window: AccessWindowKey;
  windowLabel: string;
  comparisonLabel: string;
  generatedAtIso: string;
  totalAccesses: number;
  uniqueVisitors: number;
  previousPeriodAccesses: number;
  changePct: number | null;
  averageRate: {
    value: number;
    unitLabel: string;
  };
  topPage: AccessTopPageDto | null;
  series: AccessSeriesPointDto[];
  topPages: AccessTopPageDto[];
}
