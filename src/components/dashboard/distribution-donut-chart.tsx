'use client';

import * as React from 'react';
import { Ban, CheckCircle2, CircleDashed, HelpCircle, Table, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPctOrDash } from '@/components/exams/formatters';

interface DistributionDonutChartProps {
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  overallAccuracyPct: number | null;
}

interface SegmentItem {
  key: 'CORRECT' | 'INCORRECT' | 'BLANK' | 'VOID' | 'PENDING';
  label: string;
  count: number;
  pctOfTotal: number;
  strokeColor: string;
  bgClass: string;
  textClass: string;
}

export function DistributionDonutChart({
  totalQuestions,
  correctCount,
  incorrectCount,
  blankCount,
  voidCount,
  pendingCount,
  overallAccuracyPct,
}: DistributionDonutChartProps) {
  const [showTable, setShowTable] = React.useState(false);

  const segments: SegmentItem[] = React.useMemo(() => {
    const raw: Array<Omit<SegmentItem, 'pctOfTotal'>> = [
      {
        key: 'CORRECT',
        label: 'Corretas',
        count: correctCount,
        strokeColor: 'var(--status-correct-fg)',
        bgClass: 'bg-[var(--status-correct-bg)]',
        textClass: 'text-[var(--status-correct-fg)]',
      },
      {
        key: 'INCORRECT',
        label: 'Incorretas',
        count: incorrectCount,
        strokeColor: 'var(--status-incorrect-fg)',
        bgClass: 'bg-[var(--status-incorrect-bg)]',
        textClass: 'text-[var(--status-incorrect-fg)]',
      },
      {
        key: 'BLANK',
        label: 'Em branco',
        count: blankCount,
        strokeColor: 'var(--status-blank-fg)',
        bgClass: 'bg-[var(--status-blank-bg)]',
        textClass: 'text-[var(--status-blank-fg)]',
      },
      {
        key: 'VOID',
        label: 'Anuladas',
        count: voidCount,
        strokeColor: 'var(--status-void-fg)',
        bgClass: 'bg-[var(--status-void-bg)]',
        textClass: 'text-[var(--status-void-fg)]',
      },
      {
        key: 'PENDING',
        label: 'Pendentes',
        count: pendingCount,
        strokeColor: 'var(--status-pending-fg)',
        bgClass: 'bg-[var(--status-pending-bg)]',
        textClass: 'text-[var(--status-pending-fg)]',
      },
    ];

    return raw.map((item) => ({
      ...item,
      pctOfTotal: totalQuestions > 0 ? Math.round((item.count * 10_000) / totalQuestions) / 100 : 0,
    }));
  }, [totalQuestions, correctCount, incorrectCount, blankCount, voidCount, pendingCount]);

  // Geometria do donut SVG (raio 52, circunferencia ~326.73)
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  const arcSegments = React.useMemo(() => {
    if (totalQuestions <= 0) return [];
    const active = segments.filter((s) => s.count > 0);
    let offsetAcc = 0;
    return active.map((seg) => {
      const length = (seg.count / totalQuestions) * circumference;
      const item = {
        ...seg,
        dashArray: `${length} ${Math.max(0, circumference - length)}`,
        dashOffset: -offsetAcc,
      };
      offsetAcc += length;
      return item;
    });
  }, [segments, totalQuestions, circumference]);

  function renderIcon(key: SegmentItem['key']) {
    if (key === 'CORRECT') return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
    if (key === 'INCORRECT') return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />;
    if (key === 'BLANK') return <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />;
    if (key === 'VOID') return <Ban className="h-3.5 w-3.5" aria-hidden="true" />;
    return <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />;
  }

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div>
          <CardTitle>Distribuição de Resultados</CardTitle>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Proporção sobre {totalQuestions} questão(ões) no recorte filtrado
          </p>
        </div>
        {totalQuestions > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowTable((prev) => !prev)}
            aria-pressed={showTable}
          >
            <Table className="h-3.5 w-3.5" aria-hidden="true" />
            {showTable ? 'Ver gráfico' : 'Ver tabela'}
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-center pt-5">
        {totalQuestions === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
            Sem questões disponíveis para exibir a distribuição neste filtro.
          </p>
        ) : showTable ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 font-medium">Estado</th>
                  <th className="py-2 text-right font-medium">Questões</th>
                  <th className="py-2 text-right font-medium">% do Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {segments.map((seg) => (
                  <tr key={seg.key}>
                    <td className="py-2 font-medium text-[var(--text-primary)]">{seg.label}</td>
                    <td className="py-2 text-right tabular-nums">{seg.count}</td>
                    <td className="py-2 text-right tabular-nums">
                      {formatPctOrDash(seg.pctOfTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
            <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 140 140"
                className="h-36 w-36 -rotate-90"
                role="img"
                aria-label={`Distribuição das ${totalQuestions} questões: ${correctCount} corretas, ${incorrectCount} incorretas, ${blankCount} em branco, ${voidCount} anuladas e ${pendingCount} pendentes.`}
              >
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="16"
                />
                {arcSegments.map((arc) => (
                  <circle
                    key={arc.key}
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke={arc.strokeColor}
                    strokeWidth="16"
                    strokeDasharray={arc.dashArray}
                    strokeDashoffset={arc.dashOffset}
                  >
                    <title>{`${arc.label}: ${arc.count} (${formatPctOrDash(arc.pctOfTotal)})`}</title>
                  </circle>
                ))}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {formatPctOrDash(overallAccuracyPct)}
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">Aproveit.</span>
              </div>
            </div>

            <ul className="m-0 w-full flex-1 space-y-2 p-0 text-xs">
              {segments.map((seg) => (
                <li
                  key={seg.key}
                  className="flex list-none items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5"
                >
                  <span className={`inline-flex items-center gap-1.5 font-medium ${seg.textClass}`}>
                    {renderIcon(seg.key)}
                    {seg.label}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {seg.count}{' '}
                    <span className="font-normal text-[var(--text-secondary)]">
                      ({formatPctOrDash(seg.pctOfTotal)})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
