import { CardBlockSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function PastaDetailLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando cadernos da pasta">
      <PageHeaderSkeleton withAction />
      <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-10 flex-1" />
        <Skeleton className="h-9 w-48" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CardBlockSkeleton />
        <CardBlockSkeleton />
        <CardBlockSkeleton />
      </div>
    </div>
  );
}
