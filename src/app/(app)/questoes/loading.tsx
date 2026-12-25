import { CardBlockSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function QuestoesLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando banco de questões">
      <PageHeaderSkeleton />
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
      <div className="space-y-4">
        <CardBlockSkeleton />
        <CardBlockSkeleton />
        <CardBlockSkeleton />
      </div>
    </div>
  );
}
