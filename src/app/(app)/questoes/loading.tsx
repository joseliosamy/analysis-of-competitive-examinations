import { PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function QuestoesLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando minhas pastas">
      <PageHeaderSkeleton withAction />
      <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-10 flex-1" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex items-start gap-3">
              <Skeleton className="h-11 w-11 shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
            <Skeleton className="mt-4 h-9 w-full" />
            <div className="mt-4 flex justify-between border-t border-[var(--border-subtle)] pt-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-14" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
