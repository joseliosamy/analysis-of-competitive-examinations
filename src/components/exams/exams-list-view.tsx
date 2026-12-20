'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardCheck, Clock, FileSpreadsheet, Search, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { ExamListItemAssessmentDto } from '@/modules/assessment/service';
import { EXAM_STATUS_META, formatPctOrDash, formatScorePtBr } from './formatters';

interface ExamsListViewProps {
  exams: ExamListItemAssessmentDto[];
}

export function ExamsListView({ exams }: ExamsListViewProps) {
  const [query, setQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<string>('ALL');

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return exams.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.board?.toLowerCase().includes(q) ?? false) ||
        (item.contestName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [exams, query, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Provas e Avaliações
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Registre suas respostas, compare com o gabarito oficial e consulte a pontuação e o
            desempenho por matéria e assunto.
          </p>
        </div>

        <Link
          href="/imports"
          className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)] sm:w-auto"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Importar Prova (JSON)
        </Link>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              type="text"
              role="searchbox"
              aria-label="Pesquisar prova por nome, banca ou concurso"
              placeholder="Pesquisar por nome da prova, banca ou concurso..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          <select
            aria-label="Filtrar por estado da prova"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <option value="ALL">Todos os estados</option>
            <option value="DRAFT">Rascunho</option>
            <option value="INCOMPLETE">Incompleta</option>
            <option value="ANALYZED">Avaliada</option>
            <option value="CORRECTED">Recalculada</option>
          </select>
        </CardContent>
      </Card>

      {exams.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <FileSpreadsheet className="h-10 w-10 text-[var(--text-muted)]" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
              Nenhuma prova cadastrada ainda
            </h2>
            <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
              Importe uma prova em formato JSON utilizando o Prompt Mestre para começar a registrar
              respostas e calcular seu desempenho.
            </p>
            <Link
              href="/imports"
              className="mt-5 inline-flex h-9 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Ir para Importação JSON
            </Link>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
            Nenhuma prova encontrada para os filtros selecionados.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((exam) => {
            const statusMeta = EXAM_STATUS_META[exam.status] ?? {
              label: exam.status,
              variant: 'neutral' as const,
            };
            const isEvaluated = exam.status === 'ANALYZED' || exam.status === 'CORRECTED';

            return (
              <Card key={exam.id}>
                <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="truncate">{exam.name}</CardTitle>
                      <Badge variant={statusMeta.variant}>
                        {isEvaluated ? (
                          <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
                        )}
                        {statusMeta.label}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      {[exam.contestName, exam.board].filter(Boolean).join(' · ') || 'Sem banca'} ·
                      Data: {exam.takenAt} · Regra: +
                      {formatScorePtBr(exam.scoring.pointsPerCorrect)} /{' '}
                      {formatScorePtBr(exam.scoring.pointsPerWrong)} /{' '}
                      {formatScorePtBr(exam.scoring.pointsPerBlank)}
                    </p>
                  </div>

                  <div className="flex w-full shrink-0 flex-wrap gap-2 sm:w-auto">
                    <Link
                      href={`/exams/${exam.id}`}
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)] sm:flex-initial"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {isEvaluated ? 'Abrir Resultado / Revisar' : 'Registrar Respostas'}
                    </Link>
                  </div>
                </CardHeader>

                <CardContent className="pt-4">
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5">
                      <dt className="text-[11px] text-[var(--text-secondary)]">Questões</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {exam.summary.totalQuestions} total · {exam.summary.pendingCount}{' '}
                        pendente(s)
                      </dd>
                    </div>
                    <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5">
                      <dt className="text-[11px] text-[var(--text-secondary)]">
                        Acertos / Erros / Brancos
                      </dt>
                      <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {exam.summary.correctCount}C · {exam.summary.incorrectCount}E ·{' '}
                        {exam.summary.blankCount}B
                      </dd>
                    </div>
                    <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5">
                      <dt className="text-[11px] text-[var(--text-secondary)]">
                        Aproveitamento Geral
                      </dt>
                      <dd
                        className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums"
                        title={
                          exam.summary.overallAccuracyPct === null
                            ? 'Sem questões válidas avaliadas (N/A)'
                            : 'Acertos divididos por questões válidas'
                        }
                      >
                        {formatPctOrDash(exam.summary.overallAccuracyPct)}
                      </dd>
                    </div>
                    <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5">
                      <dt className="text-[11px] text-[var(--text-secondary)]">
                        Pontuação Líquida
                      </dt>
                      <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {formatScorePtBr(exam.summary.netScore)} /{' '}
                        {formatScorePtBr(exam.summary.maxPossibleScore)} pts
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
