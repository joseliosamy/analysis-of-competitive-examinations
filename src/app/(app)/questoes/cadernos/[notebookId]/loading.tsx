import { Skeleton } from '@/components/ui/skeleton';

export default function CadernoPlayerLoading() {
  return (
    <div className="scroll-stable mx-auto w-full max-w-5xl space-y-3 px-4 py-5 sm:px-6">
      <Skeleton className="h-3.5 w-64" />

      <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] shadow-sm">
        {/* Faixa 1 — Cabecalho */}
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3">
            <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-48" />
              <Skeleton className="h-3 w-64" />
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: 7 }).map((_, idx) => (
              <Skeleton key={idx} className="h-9 w-9 rounded-sm" />
            ))}
          </div>
        </div>

        {/* Faixa 2 — Sub-cabecalho de origem */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-4 py-2.5 sm:px-6">
          <Skeleton className="h-4 w-80 max-w-[70%]" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 w-8 rounded-sm" />
            <Skeleton className="h-8 w-8 rounded-sm" />
          </div>
        </div>

        {/* Faixa 3 & 4 — Enunciado, Alternativas e Acoes */}
        <div className="px-4 py-6 sm:px-8 sm:py-7">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-3/4" />
          </div>

          <div className="mt-6 border-t border-[var(--border-subtle)]">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3.5 border-b border-[var(--border-subtle)] px-3.5 py-3.5 sm:px-4"
              >
                <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
            ))}
          </div>

          <div className="mt-5 space-y-3">
            <Skeleton className="h-9 w-40 rounded-sm" />
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4].map((idx) => (
                <Skeleton key={idx} className="h-8 w-8 rounded-sm" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
