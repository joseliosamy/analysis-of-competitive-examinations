import { CardBlockSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function NotasDeCorteLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando notas de corte">
      <PageHeaderSkeleton />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
        <CardBlockSkeleton className="lg:col-span-8" />
      </div>
    </div>
  );
}
