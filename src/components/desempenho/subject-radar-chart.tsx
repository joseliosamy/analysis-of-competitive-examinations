'use client';

import * as React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPctHuman, normalizeSubjectDisplayName } from '@/lib/human-formatters';

interface RadarSubjectPoint {
  id: string;
  name: string;
  accuracyPct: number;
}

interface SubjectRadarChartProps {
  subjects: RadarSubjectPoint[];
}

/**
 * Grafico Radar de Equilibrio por Materia (inspirado no CY • FOCUS / Prism).
 * Renderizado estritamente quando ha entre 3 e 10 materias classificadas.
 */
export function SubjectRadarChart({ subjects }: SubjectRadarChartProps) {
  if (subjects.length < 3 || subjects.length > 10) {
    return null;
  }

  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 92;
  const levels = [25, 50, 75, 100];
  const count = subjects.length;

  function pointAt(index: number, pct: number): { x: number; y: number } {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, pct)) / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  }

  const dataPolygon = subjects
    .map((s, idx) => {
      const p = pointAt(idx, s.accuracyPct);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Equilíbrio por matéria</CardTitle>
        <p className="text-xs text-[var(--text-secondary)]">
          Aproveitamento percentual em cada matéria avaliada
        </p>
      </CardHeader>
      <CardContent className="flex flex-col items-center">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="Gráfico radar de aproveitamento por matéria"
          className="h-64 w-full max-w-[300px] overflow-visible"
        >
          {/* Aneis concentricos */}
          {levels.map((lvl) => {
            const ringPoints = subjects
              .map((_, idx) => {
                const p = pointAt(idx, lvl);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={ringPoints}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
            );
          })}

          {/* Eixos radiais */}
          {subjects.map((s, idx) => {
            const end = pointAt(idx, 100);
            return (
              <line
                key={`axis-${s.id}`}
                x1={cx}
                y1={cy}
                x2={end.x}
                y2={end.y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
            );
          })}

          {/* Area preenchida Prism */}
          <polygon
            points={dataPolygon}
            fill="var(--brand-primary-soft)"
            stroke="var(--accent-primary)"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Pontos + rotulos */}
          {subjects.map((s, idx) => {
            const p = pointAt(idx, s.accuracyPct);
            const labelPos = pointAt(idx, 122);
            const shortName = normalizeSubjectDisplayName(s.name);
            const display = shortName.length > 16 ? `${shortName.slice(0, 15)}…` : shortName;
            return (
              <g key={`pt-${s.id}`}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="3.5"
                  fill="var(--accent-primary)"
                  stroke="var(--bg-surface-solid)"
                  strokeWidth="1.5"
                >
                  <title>{`${shortName}: ${formatPctHuman(s.accuracyPct)}`}</title>
                </circle>
                <text
                  x={labelPos.x}
                  y={labelPos.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="var(--text-secondary)"
                  fontSize="10"
                  fontWeight="500"
                >
                  {display}
                </text>
              </g>
            );
          })}
        </svg>
      </CardContent>
    </Card>
  );
}
