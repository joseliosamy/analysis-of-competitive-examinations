'use client';

import * as React from 'react';
import { Ban, Plus, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  RESOLUTION_STATUS_LABELS,
  type BuilderFiltersState,
  type CommentaryFilterValue,
  type DifficultyLevel,
  type ExpectedAnswerFilterValue,
  type FavoritesFilterValue,
  type QuestionTypeFilterValue,
  type ResolutionStatusFilterValue,
} from './builder-state';

// =============================================================================
// 1. FAVORITAS
// =============================================================================

interface FavoritesPanelProps {
  value: FavoritesFilterValue;
  onChange: (next: FavoritesFilterValue) => void;
}

export function FavoritesPanel({ value, onChange }: FavoritesPanelProps) {
  const options: Array<{ value: FavoritesFilterValue; title: string; desc: string }> = [
    {
      value: 'ALL',
      title: 'Sem filtro de favoritas',
      desc: 'Incluir tanto questões favoritas quanto não favoritas.',
    },
    {
      value: 'ONLY_FAVORITES',
      title: 'Somente questões favoritas',
      desc: 'Traz apenas questões que você marcou como favorita.',
    },
    {
      value: 'EXCLUDE_FAVORITES',
      title: 'Excluir questões favoritas',
      desc: 'Oculta questões já marcadas como favorita.',
    },
  ];

  return (
    <div className="space-y-2.5">
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={cn(
              'flex w-full items-start gap-3 rounded-[var(--radius-md)] border p-3.5 text-left transition-colors',
              active
                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/30'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]',
            )}
          >
            <Star
              className={cn(
                'mt-0.5 h-4 w-4 shrink-0',
                active ? 'text-[var(--brand-primary)]' : 'text-[var(--text-muted)]',
              )}
              aria-hidden="true"
            />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">{opt.title}</p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{opt.desc}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// =============================================================================
// 2. ENUNCIADOS
// =============================================================================

interface StatementTermsPanelProps {
  terms: BuilderFiltersState['statementTerms'];
  onAddTerm: (term: string, mode: 'include' | 'exclude') => void;
  onRemoveTerm: (term: string, mode: 'include' | 'exclude') => void;
}

export function StatementTermsPanel({
  terms,
  onAddTerm,
  onRemoveTerm,
}: StatementTermsPanelProps) {
  const [inputValue, setInputValue] = React.useState('');
  const [mode, setMode] = React.useState<'include' | 'exclude'>('include');

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!inputValue.trim()) return;
    onAddTerm(inputValue, mode);
    setInputValue('');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode('include')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors',
            mode === 'include'
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Incluir termo
        </button>
        <button
          type="button"
          onClick={() => setMode('exclude')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors',
            mode === 'exclude'
              ? 'border-rose-600 bg-rose-600 text-white'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          Excluir termo
        </button>
      </div>

      <form onSubmit={handleAdd} className="flex items-center gap-2">
        <Input
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Ex.: doença, segurado especial, licitação..."
          aria-label="Termo no enunciado ou alternativa"
        />
        <Button type="submit" disabled={!inputValue.trim()}>
          Adicionar
        </Button>
      </form>

      <p className="text-xs text-[var(--text-secondary)]">
        A busca ignora acentos e maiúsculas/minúsculas (ex.: <strong>doença</strong> encontra{' '}
        <strong>doenca</strong>) no enunciado e nas alternativas.
      </p>

      {terms.include.length > 0 || terms.exclude.length > 0 ? (
        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
          {terms.include.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                Termos incluídos
              </p>
              <div className="flex flex-wrap gap-1.5">
                {terms.include.map((term) => (
                  <span
                    key={`inc-${term}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                  >
                    {term}
                    <button
                      type="button"
                      onClick={() => onRemoveTerm(term, 'include')}
                      aria-label={`Remover termo ${term}`}
                      className="opacity-75 hover:opacity-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {terms.exclude.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-rose-700 uppercase dark:text-rose-300">
                Termos excluídos
              </p>
              <div className="flex flex-wrap gap-1.5">
                {terms.exclude.map((term) => (
                  <span
                    key={`exc-${term}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-800 dark:text-rose-200"
                  >
                    {term}
                    <button
                      type="button"
                      onClick={() => onRemoveTerm(term, 'exclude')}
                      aria-label={`Remover exclusão do termo ${term}`}
                      className="opacity-75 hover:opacity-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// =============================================================================
// 3. OPCOES (5 GRUPOS VISUAIS)
// =============================================================================

interface OptionsPanelProps {
  options: BuilderFiltersState['options'];
  onSetCommentary: (val: CommentaryFilterValue) => void;
  onToggleDifficulty: (val: DifficultyLevel) => void;
  onToggleQuestionType: (val: QuestionTypeFilterValue) => void;
  onSetExpectedAnswer: (val: ExpectedAnswerFilterValue) => void;
  onToggleResolutionStatus: (val: ResolutionStatusFilterValue) => void;
}

const DIFFICULTY_LIST: DifficultyLevel[] = ['VERY_EASY', 'EASY', 'MEDIUM', 'HARD', 'VERY_HARD'];
const QUESTION_TYPE_LIST: QuestionTypeFilterValue[] = ['SINGLE_CHOICE', 'TRUE_FALSE'];
const RESOLUTION_LIST: ResolutionStatusFilterValue[] = [
  'EXCLUDE_CORRECT',
  'EXCLUDE_WRONG',
  'EXCLUDE_SOLVED',
  'ONLY_UNSOLVED',
  'ONLY_WRONG',
];

export function OptionsPanel({
  options,
  onSetCommentary,
  onToggleDifficulty,
  onToggleQuestionType,
  onSetExpectedAnswer,
  onToggleResolutionStatus,
}: OptionsPanelProps) {
  return (
    <div className="space-y-5">
      {/* Grupo 1: Solucao da questao */}
      <section className="space-y-2">
        <h3 className="border-b border-[var(--border-subtle)] pb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          1. Solução da questão
        </h3>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {(
            [
              { val: 'ANY', label: 'Qualquer questão' },
              { val: 'HAS_COMMENTARY', label: 'Somente comentadas (IA ou nota)' },
              { val: 'HAS_AI_COMMENTARY', label: 'Somente com comentário IA' },
              { val: 'HAS_PERSONAL_NOTE', label: 'Somente com anotação pessoal' },
            ] as const
          ).map(({ val, label }) => {
            const active = options.commentary === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => onSetCommentary(val)}
                aria-pressed={active}
                className={cn(
                  'rounded-[var(--radius-sm)] border px-3 py-2 text-left text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Grupo 2: Dificuldade da questao */}
      <section className="space-y-2">
        <h3 className="border-b border-[var(--border-subtle)] pb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          2. Dificuldade da questão
        </h3>
        <div className="flex flex-wrap gap-2">
          {DIFFICULTY_LIST.map((diff) => {
            const active = options.difficulties.includes(diff);
            return (
              <button
                key={diff}
                type="button"
                onClick={() => onToggleDifficulty(diff)}
                aria-pressed={active}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                {DIFFICULTY_LABELS[diff]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Grupo 3: Tipo de questao */}
      <section className="space-y-2">
        <h3 className="border-b border-[var(--border-subtle)] pb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          3. Tipo de questão
        </h3>
        <div className="flex flex-wrap gap-2">
          {QUESTION_TYPE_LIST.map((qt) => {
            const active = options.questionTypes.includes(qt);
            return (
              <button
                key={qt}
                type="button"
                onClick={() => onToggleQuestionType(qt)}
                aria-pressed={active}
                className={cn(
                  'rounded-[var(--radius-sm)] border px-3.5 py-2 text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                {QUESTION_TYPE_LABELS[qt]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Grupo 4: Gabarito da questao (C/E) */}
      <section className="space-y-2">
        <h3 className="border-b border-[var(--border-subtle)] pb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          4. Gabarito da questão (Certo/Errado)
        </h3>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { val: 'ANY', label: 'Qualquer' },
              { val: 'C', label: 'CERTO' },
              { val: 'E', label: 'ERRADO' },
            ] as const
          ).map((item) => {
            const active = options.expectedAnswer === item.val;
            return (
              <button
                key={item.val}
                type="button"
                onClick={() => onSetExpectedAnswer(item.val)}
                aria-pressed={active}
                className={cn(
                  'rounded-[var(--radius-sm)] border px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Grupo 5: Resolucoes e acertos */}
      <section className="space-y-2">
        <h3 className="border-b border-[var(--border-subtle)] pb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          5. Resoluções e acertos
        </h3>
        <div className="space-y-1.5">
          {RESOLUTION_LIST.map((rs) => {
            const checked = options.resolutionStatus.includes(rs);
            return (
              <label
                key={rs}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border px-3 py-2 text-xs font-medium transition-colors',
                  checked
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleResolutionStatus(rs)}
                  className="rounded border-[var(--border-strong)]"
                />
                {RESOLUTION_STATUS_LABELS[rs]}
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
