import { Skeleton } from '@/components/ui/skeleton';

export default function CadernoPlayerLoading() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-3">
        <Skeleton className="h-3.5 w-64" />
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-3.5 w-72" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-20" />
            </div>
          </div>
          <Skeleton className="mt-3 h-2 w-full rounded-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
            <div className="space-y-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-3.5 w-56" />
            </div>
            <Skeleton className="h-9 w-24" />
          </div>
          <div className="mt-5 space-y-2.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
          <div className="mt-6 space-y-2.5">
            {[1, 2, 3, 4].map((idx) => (
              <Skeleton key={idx} className="h-14 w-full rounded-[var(--radius-md)]" />
            ))}
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
            <Skeleton className="h-10 w-28" />
            <div className="flex gap-2">
              <Skeleton className="h-10 w-24" />
              <Skeleton className="h-10 w-24" />
            </div>
          </div>
        </div>

        <div className="hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:block">
          <Skeleton className="mb-3 h-4 w-36" />
          <div className="mb-3 flex flex-wrap gap-1.5">
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 20 }).map((_, idx) => (
              <Skeleton key={idx} className="h-9 w-full rounded-[var(--radius-sm)]" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
