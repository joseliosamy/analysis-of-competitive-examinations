import { CardBlockSkeleton, KpiRowSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function AdminLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando painel administrativo">
      <PageHeaderSkeleton />
      <div className="inline-flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
        <Skeleton className="h-9 w-28 rounded-[var(--radius-md)]" />
        <Skeleton className="h-9 w-36 rounded-[var(--radius-md)]" />
        <Skeleton className="h-9 w-36 rounded-[var(--radius-md)]" />
      </div>
      <KpiRowSkeleton count={3} />
      <CardBlockSkeleton />
    </div>
  );
}
