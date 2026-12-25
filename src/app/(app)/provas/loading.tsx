import { CardBlockSkeleton, KpiRowSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function ProvasLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando suas provas">
      <PageHeaderSkeleton withAction />
      <div className="inline-flex gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
      </div>
      <KpiRowSkeleton count={4} />
      <div className="space-y-3">
        <CardBlockSkeleton />
        <CardBlockSkeleton />
        <CardBlockSkeleton />
      </div>
    </div>
  );
}
