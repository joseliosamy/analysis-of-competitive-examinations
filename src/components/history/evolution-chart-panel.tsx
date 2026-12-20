'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowDownRight,
  ArrowUpRight,
  Info,
  LineChart,
  Minus,
  Table as TableIcon,
} from 'lucide-react';
import { formatPctOrDash, formatScorePtBr } from '@/components/exams/formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { EvolutionSeriesDto } from '@/modules/history/analytics-rules';
import {
  EVOLUTION_TREND_META,
  formatDeltaPp,
  formatIsoDatePtBr,
  formatRelativeVariationPct,
  HISTORY_VISUAL_STATE_META,
} from './history-formatters';

interface EvolutionChartPanelProps {
  evolution: EvolutionSeriesDto;
}

export function EvolutionChartPanel({ evolution }: EvolutionChartPanelProps) {
  const [showTable, setShowTable] = React.useState(false);

  const validPoints = React.useMemo(
    () => evolution.points.filter((p) => p.overallAccuracyPct !== null),
    [evolution.points],
  );

  const trendMeta = EVOLUTION_TREND_META[evolution.trendCategory];

  if (evolution.points.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
          Nenhuma avaliação encontrada no recorte atual para construir a linha do tempo de evolução.
        </CardContent>
      </Card>
    );
  }

  // Coordenadas do grafico SVG cronologico
  const svgWidth = 760;
  const svgHeight = 250;
  const padLeft = 52;
  const padRight = 52;
  const padTop = 20;
  const padBottom = 48;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const coordPoints = validPoints.map((pt, idx) => {
    const x =
      validPoints.length === 1
        ? padLeft + plotWidth / 2
        : padLeft + (idx / (validPoints.length - 1)) * plotWidth;
    const acc = pt.overallAccuracyPct ?? 0;
    const prec = pt.answeredPrecisionPct;
    const yAcc = padTop + plotHeight - (Math.min(100, Math.max(0, acc)) / 100) * plotHeight;
    const yPrec =
      prec !== null
        ? padTop + plotHeight - (Math.min(100, Math.max(0, prec)) / 100) * plotHeight
        : null;
    return { pt, x, yAcc, yPrec };
  });

  const accuracyPath =
    coordPoints.length >= 2
      ? coordPoints
          .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yAcc.toFixed(1)}`)
          .join(' ')
      : null;

  const precisionPoints = coordPoints.filter((c) => c.yPrec !== null);
  const precisionPath =
    precisionPoints.length >= 2
      ? precisionPoints
          .map(
            (c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${(c.yPrec ?? 0).toFixed(1)}`,
          )
          .join(' ')
      : null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-col items-start gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Evolução Cronológica do Aproveitamento</CardTitle>
              <Badge variant={trendMeta.variant}>{trendMeta.label}</Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {evolution.interpretationMessage}
            </p>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowTable((prev) => !prev)}
            aria-pressed={showTable}
          >
            {showTable ? (
              <>
                <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
                Ver gráfico
              </>
            ) : (
              <>
                <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Ver tabela
              </>
            )}
          </Button>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          {evolution.firstToLastDeltaPp !== null ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3.5 py-2.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Variação observada (primeira → mais recente):
              </span>
              <DeltaBadge deltaPp={evolution.firstToLastDeltaPp} />
              <span className="text-[var(--text-muted)]">
                ({evolution.validExamsCount} avaliações com questões válidas)
              </span>
            </div>
          ) : null}

          {!showTable ? (
            validPoints.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
                As avaliações selecionadas ainda não possuem questões válidas concluídas para traçar
                o gráfico percentual.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--brand-primary)]"
                      aria-hidden="true"
                    />
                    Aproveitamento Geral (%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--brand-secondary)]"
                      aria-hidden="true"
                    />
                    Precisão nas Respondidas (%)
                  </span>
                </div>

                <div className="w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                  <svg
                    viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                    className="h-auto w-full"
                    role="img"
                    aria-label="Gráfico de linha da evolução cronológica do aproveitamento percentual e precisão nas respondidas"
                  >
                    <title>Evolução cronológica do aproveitamento percentual</title>
                    {[0, 25, 50, 75, 100].map((tick) => {
                      const y = padTop + plotHeight - (tick / 100) * plotHeight;
                      return (
                        <g key={tick}>
                          <line
                            x1={padLeft}
                            y1={y}
                            x2={svgWidth - padRight}
                            y2={y}
                            stroke="var(--border-subtle)"
                            strokeDasharray={tick === 0 || tick === 100 ? undefined : '4 4'}
                          />
                          <text
                            x={padLeft - 8}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="11"
                            fill="var(--text-muted)"
                          >
                            {tick}%
                          </text>
                        </g>
                      );
                    })}

                    {precisionPath ? (
                      <path
                        d={precisionPath}
                        fill="none"
                        stroke="var(--brand-secondary)"
                        strokeWidth="2"
                        strokeDasharray="5 3"
                      />
                    ) : null}

                    {accuracyPath ? (
                      <path
                        d={accuracyPath}
                        fill="none"
                        stroke="var(--brand-primary)"
                        strokeWidth="2.75"
                      />
                    ) : null}

                    {coordPoints.map((c, idx) => {
                      const showLabel =
                        coordPoints.length <= 8 ||
                        idx === 0 ||
                        idx === coordPoints.length - 1 ||
                        idx % Math.ceil(coordPoints.length / 6) === 0;
                      return (
                        <g key={c.pt.examId}>
                          {c.yPrec !== null ? (
                            <circle
                              cx={c.x}
                              cy={c.yPrec}
                              r="4"
                              fill="var(--brand-secondary)"
                              stroke="var(--bg-surface)"
                              strokeWidth="1.5"
                            >
                              <title>{`${c.pt.examName} (${formatIsoDatePtBr(c.pt.takenAt)}) — Precisão: ${formatPctOrDash(c.pt.answeredPrecisionPct)}`}</title>
                            </circle>
                          ) : null}
                          <circle
                            cx={c.x}
                            cy={c.yAcc}
                            r="5"
                            fill="var(--brand-primary)"
                            stroke="var(--bg-surface)"
                            strokeWidth="2"
                          >
                            <title>{`${c.pt.examName} (${formatIsoDatePtBr(c.pt.takenAt)}) — Aproveitamento: ${formatPctOrDash(c.pt.overallAccuracyPct)}`}</title>
                          </circle>
                          {showLabel ? (
                            <text
                              x={c.x}
                              y={svgHeight - 14}
                              textAnchor="middle"
                              fontSize="10.5"
                              fill="var(--text-secondary)"
                            >
                              {formatIsoDatePtBr(c.pt.takenAt)}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )
          ) : null}

          {/* Tabela cronologica detalhada (sempre visivel quando showTable=true, ou como lista complementar responsiva) */}
          <div className={showTable ? 'block' : 'space-y-2'}>
            {showTable ? (
              <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Data</th>
                      <th className="px-3 py-2.5 font-semibold">Avaliação</th>
                      <th className="px-3 py-2.5 font-semibold">Situação</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Questões</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Aproveitamento</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Variação (p.p.)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Variação rel. (%)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Nota (escala)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {evolution.points.map((pt) => {
                      const stateMeta = HISTORY_VISUAL_STATE_META[pt.visualState];
                      return (
                        <tr key={pt.examId} className="bg-[var(--bg-surface)]">
                          <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                            {formatIsoDatePtBr(pt.takenAt)}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                            <Link
                              href={`/history/${pt.examId}`}
                              className="hover:text-[var(--brand-primary)] hover:underline"
                            >
                              {pt.examName}
                            </Link>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={stateMeta.variant}>{stateMeta.label}</Badge>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {pt.correctCount}/{pt.validQuestions} válidas ({pt.totalQuestions}{' '}
                            total)
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                            {formatPctOrDash(pt.overallAccuracyPct)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <DeltaBadge deltaPp={pt.deltaAccuracyPpFromPrevious} />
                          </td>
                          <td className="px-3 py-2.5 text-right text-[var(--text-secondary)] tabular-nums">
                            {formatRelativeVariationPct(pt.relativeAccuracyChangePctFromPrevious)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[var(--text-secondary)] tabular-nums">
                            {formatScorePtBr(pt.netScore)} / {formatScorePtBr(pt.maxPossibleScore)}{' '}
                            pts
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {evolution.points.map((pt) => (
                  <div
                    key={pt.examId}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/history/${pt.examId}`}
                        className="block truncate font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline"
                      >
                        {pt.examName}
                      </Link>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {formatIsoDatePtBr(pt.takenAt)} · {pt.correctCount}/{pt.validQuestions}{' '}
                        válidas
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {formatPctOrDash(pt.overallAccuracyPct)}
                      </span>
                      <DeltaBadge deltaPp={pt.deltaAccuracyPpFromPrevious} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Alert variant="info" className="text-xs">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p>{evolution.statisticalCaveat}</p>
                {!evolution.isRawScoreComparableAcrossSeries && evolution.points.length > 1 ? (
                  <p className="font-medium">
                    Nota sobre pontuação bruta: esta série mistura provas com regras ou pontuações
                    máximas distintas; por isso, a evolução temporal utiliza o Aproveitamento
                    Percentual (%) e não soma nem traça linha única de notas brutas incompatíveis.
                  </p>
                ) : null}
              </div>
            </div>
          </Alert>
        </CardContent>
      </Card>
    </div>
  );
}

export function DeltaBadge({ deltaPp }: { deltaPp: number | null }) {
  if (deltaPp === null || !Number.isFinite(deltaPp)) {
    return <span className="text-xs text-[var(--text-muted)] tabular-nums">—</span>;
  }

  if (deltaPp > 0) {
    return (
      <Badge variant="correct" className="tabular-nums">
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        {formatDeltaPp(deltaPp)}
      </Badge>
    );
  }

  if (deltaPp < 0) {
    return (
      <Badge variant="incorrect" className="tabular-nums">
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
        {formatDeltaPp(deltaPp)}
      </Badge>
    );
  }

  return (
    <Badge variant="neutral" className="tabular-nums">
      <Minus className="h-3 w-3" aria-hidden="true" />
      {formatDeltaPp(0)}
    </Badge>
  );
}
