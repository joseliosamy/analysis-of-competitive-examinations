import { PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function ExcluidosLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando lixeira">
      <PageHeaderSkeleton withAction />
      <div className="flex gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-8 w-36" />
      </div>
      <div className="space-y-2.5">
        <Skeleton className="h-20 w-full rounded-[var(--radius-lg)]" />
        <Skeleton className="h-20 w-full rounded-[var(--radius-lg)]" />
        <Skeleton className="h-20 w-full rounded-[var(--radius-lg)]" />
      </div>
    </div>
  );
}
