import { CardBlockSkeleton, KpiRowSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function ResultadoProvaLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando resultado da prova">
      <Skeleton className="h-4 w-44" />
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-3">
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
      </div>
      <div className="inline-flex gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
      </div>
      <KpiRowSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <CardBlockSkeleton className="lg:col-span-5" />
        <CardBlockSkeleton className="lg:col-span-7" />
      </div>
    </div>
  );
}
