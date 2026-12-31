'use client';

import * as React from 'react';
import { CheckCircle2, Clock, Grid, Loader2, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export interface EarlyAnswerEntry {
  n: number;
  status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED';
  value: string | null;
}

interface EarlyAnswerCardProps {
  questionCount: number;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  title?: string | null;
  board?: string | null;
  isBackgroundReading: boolean;
  activeStageLabel: string;
  elapsedSeconds: number;
  submittedAlready: boolean;
  isSubmitting: boolean;
  onSubmitAnswers: (answers: EarlyAnswerEntry[]) => Promise<void> | void;
}

const MC_OPTIONS = ['A', 'B', 'C', 'D', 'E'] as const;

interface EarlyRowProps {
  n: number;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  entry: EarlyAnswerEntry;
  isFocused: boolean;
  onSelect: (n: number, status: 'ANSWERED' | 'BLANK', value: string | null) => void;
  onFocusRow: (n: number) => void;
}

const EarlyAnswerRow = React.memo(function EarlyAnswerRow({
  n,
  evaluationMode,
  entry,
  isFocused,
  onSelect,
  onFocusRow,
}: EarlyRowProps) {
  return (
    <div
      onClick={() => onFocusRow(n)}
      className={`flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-2.5 py-2 transition-colors ${
        isFocused
          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
      }`}
    >
      <span className="min-w-[2.5rem] text-xs font-semibold text-[var(--text-primary)] tabular-nums">
        #{String(n).padStart(3, '0')}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {evaluationMode === 'TRUE_FALSE' ? (
          <>
            <button
              type="button"
              onClick={() => onSelect(n, 'ANSWERED', 'TRUE')}
              className={`h-7 min-w-[2rem] rounded px-2 text-xs font-semibold transition-colors ${
                entry.status === 'ANSWERED' && entry.value === 'TRUE'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]'
              }`}
            >
              C
            </button>
            <button
              type="button"
              onClick={() => onSelect(n, 'ANSWERED', 'FALSE')}
              className={`h-7 min-w-[2rem] rounded px-2 text-xs font-semibold transition-colors ${
                entry.status === 'ANSWERED' && entry.value === 'FALSE'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]'
              }`}
            >
              E
            </button>
          </>
        ) : (
          MC_OPTIONS.map((letter) => (
            <button
              key={letter}
              type="button"
              onClick={() => onSelect(n, 'ANSWERED', letter)}
              className={`h-7 min-w-[1.85rem] rounded px-1.5 text-xs font-semibold transition-colors ${
                entry.status === 'ANSWERED' && entry.value === letter
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]'
              }`}
            >
              {letter}
            </button>
          ))
        )}
        <button
          type="button"
          onClick={() => onSelect(n, 'BLANK', null)}
          className={`h-7 rounded px-2 text-[11px] font-medium transition-colors ${
            entry.status === 'BLANK'
              ? 'bg-[var(--text-secondary)] text-white'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
          }`}
        >
          Branco
        </button>
      </div>
    </div>
  );
});

/**
 * Cartao-resposta antecipado (Decisoes 2, 5 e 6):
 * Abre assim que a quantidade de questoes e o tipo de resposta sao identificados,
 * permitindo marcar e enviar as respostas enquanto a leitura da prova continua em segundo plano.
 */
export function EarlyAnswerCard({
  questionCount,
  evaluationMode,
  title,
  board,
  isBackgroundReading,
  activeStageLabel,
  elapsedSeconds,
  submittedAlready,
  isSubmitting,
  onSubmitAnswers,
}: EarlyAnswerCardProps) {
  const safeCount = Math.max(1, Math.min(300, questionCount));
  const [answersMap, setAnswersMap] = React.useState<Map<number, EarlyAnswerEntry>>(() => {
    const map = new Map<number, EarlyAnswerEntry>();
    for (let n = 1; n <= safeCount; n += 1) {
      map.set(n, { n, status: 'NOT_PROVIDED', value: null });
    }
    return map;
  });
  const [focusedQ, setFocusedQ] = React.useState<number>(1);

  const handleSelect = React.useCallback(
    (n: number, status: 'ANSWERED' | 'BLANK', value: string | null) => {
      setAnswersMap((prev) => {
        const next = new Map(prev);
        next.set(n, { n, status, value });
        return next;
      });
      setFocusedQ(Math.min(safeCount, n + 1));
    },
    [safeCount],
  );

  // Atalhos de teclado rapidos no cartao-resposta antecipado
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const key = e.key.toUpperCase();
      if (evaluationMode === 'TRUE_FALSE') {
        if (key === 'C') {
          e.preventDefault();
          handleSelect(focusedQ, 'ANSWERED', 'TRUE');
        } else if (key === 'E') {
          e.preventDefault();
          handleSelect(focusedQ, 'ANSWERED', 'FALSE');
        } else if (key === '-' || key === 'B') {
          e.preventDefault();
          handleSelect(focusedQ, 'BLANK', null);
        }
      } else {
        if (['A', 'B', 'C', 'D', 'E'].includes(key)) {
          e.preventDefault();
          handleSelect(focusedQ, 'ANSWERED', key);
        } else if (key === '-' || key === '.') {
          e.preventDefault();
          handleSelect(focusedQ, 'BLANK', null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [evaluationMode, focusedQ, handleSelect]);

  const entries = React.useMemo(
    () => Array.from({ length: safeCount }, (_, i) => answersMap.get(i + 1) ?? { n: i + 1, status: 'NOT_PROVIDED' as const, value: null }),
    [answersMap, safeCount],
  );

  const filledCount = React.useMemo(
    () => entries.filter((e) => e.status === 'ANSWERED' || e.status === 'BLANK').length,
    [entries],
  );

  const handleMarkRemainingBlank = () => {
    setAnswersMap((prev) => {
      const next = new Map(prev);
      for (let n = 1; n <= safeCount; n += 1) {
        const cur = next.get(n);
        if (!cur || cur.status === 'NOT_PROVIDED') {
          next.set(n, { n, status: 'BLANK', value: null });
        }
      }
      return next;
    });
  };

  return (
    <Card className="border-[var(--brand-primary)]/40">
      <CardContent className="space-y-4 pt-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Grid className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Cartão-resposta liberado ({safeCount} questões)
              </h2>
              <Badge variant="neutral">
                {evaluationMode === 'TRUE_FALSE' ? 'Certo / Errado' : 'Múltipla escolha (A–E)'}
              </Badge>
              {board ? <Badge variant="neutral">{board}</Badge> : null}
            </div>
            {title ? (
              <p className="text-xs text-[var(--text-secondary)]">{title}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
            <span>
              Marcadas: <strong className="text-[var(--text-primary)]">{filledCount}/{safeCount}</strong>
            </span>
          </div>
        </div>

        {isBackgroundReading ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
            <span className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
              <span>
                <strong>Leitura em segundo plano:</strong> {activeStageLabel}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums opacity-85">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {elapsedSeconds}s
            </span>
          </div>
        ) : null}

        {submittedAlready ? (
          <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-3 py-2 text-xs font-medium text-[var(--status-correct-fg)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Marcações registradas! Assim que a leitura finalizar, a nota aparecerá automaticamente nesta tela.
            </span>
          </div>
        ) : null}

        <div className="scroll-stable grid max-h-[360px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <EarlyAnswerRow
              key={entry.n}
              n={entry.n}
              evaluationMode={evaluationMode}
              entry={entry}
              isFocused={focusedQ === entry.n}
              onSelect={handleSelect}
              onFocusRow={setFocusedQ}
            />
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleMarkRemainingBlank}
            >
              Marcar restantes em branco
            </Button>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Atalhos: {evaluationMode === 'TRUE_FALSE' ? 'C, E ou - (branco)' : 'A–E ou - (branco)'}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            loading={isSubmitting}
            loadingText="Enviando marcações..."
            disabled={filledCount === 0}
            onClick={() => void onSubmitAnswers(entries)}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {submittedAlready ? 'Atualizar marcações enviadas' : 'Enviar cartão e calcular nota'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
