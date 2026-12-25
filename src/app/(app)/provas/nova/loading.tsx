import { PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function AdicionarProvaLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando envio de prova">
      <Skeleton className="h-4 w-40" />
      <PageHeaderSkeleton />
      <div className="grid grid-cols-1 gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 sm:grid-cols-2">
        <Skeleton className="h-10 w-full rounded-[var(--radius-md)]" />
        <Skeleton className="h-10 w-full rounded-[var(--radius-md)]" />
      </div>
      <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10">
        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
          <Skeleton className="h-12 w-12 rounded-full" />
          <Skeleton className="h-5 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      </div>
    </div>
  );
}
