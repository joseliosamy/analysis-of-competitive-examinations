import { CardBlockSkeleton, KpiRowSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function DesempenhoLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando painel de desempenho">
      <PageHeaderSkeleton withAction />
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
      <KpiRowSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <CardBlockSkeleton className="lg:col-span-5" />
        <CardBlockSkeleton className="lg:col-span-7" />
      </div>
      <CardBlockSkeleton />
    </div>
  );
}
