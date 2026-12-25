'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { formatIsoDatePtBr } from '@/components/history/history-formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CardBlockSkeleton } from '@/components/ui/skeleton';

const EvolutionChartPanel = dynamic(
  () => import('@/components/history/evolution-chart-panel').then((m) => m.EvolutionChartPanel),
  { loading: () => <CardBlockSkeleton /> },
);
import { formatExamStatusHuman, formatPctHuman, formatScoreHuman } from '@/lib/human-formatters';
import type { ExamListItemAssessmentDto } from '@/modules/assessment/service';
import type { EvolutionSeriesDto } from '@/modules/history/analytics-rules';

interface MinhasProvasWorkspaceProps {
  initialExams: ExamListItemAssessmentDto[];
  initialEvolution: EvolutionSeriesDto;
  initialTab?: 'lista' | 'evolucao';
}

type SortKey = 'recent' | 'highest' | 'lowest';

export function MinhasProvasWorkspace({
  initialExams,
  initialEvolution,
  initialTab = 'lista',
}: MinhasProvasWorkspaceProps) {
  const router = useRouter();
  const [, startRefreshTransition] = React.useTransition();
  const [exams, setExams] = React.useState<ExamListItemAssessmentDto[]>(initialExams);
  const [activeTab, setActiveTab] = React.useState<'lista' | 'evolucao'>(
    initialExams.length >= 2 ? initialTab : 'lista',
  );
  const [query, setQuery] = React.useState('');
  const [sortBy, setSortBy] = React.useState<SortKey>('recent');
  const [openMenuId, setOpenMenuId] = React.useState<string | null>(null);

  // Modal de edicao simples
  const [editingExam, setEditingExam] = React.useState<ExamListItemAssessmentDto | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editContest, setEditContest] = React.useState('');
  const [editBoard, setEditBoard] = React.useState('');
  const [editDate, setEditDate] = React.useState('');
  const [isSavingEdit, setIsSavingEdit] = React.useState(false);

  // Modal de exclusao
  const [deletingExam, setDeletingExam] = React.useState<ExamListItemAssessmentDto | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);

  React.useEffect(() => {
    function handleOutside() {
      setOpenMenuId(null);
    }
    if (openMenuId) {
      document.addEventListener('click', handleOutside);
      return () => document.removeEventListener('click', handleOutside);
    }
    return undefined;
  }, [openMenuId]);

  const filteredExams = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = exams.filter((exam) => {
      if (!q) return true;
      return (
        exam.name.toLowerCase().includes(q) ||
        (exam.contestName?.toLowerCase().includes(q) ?? false) ||
        (exam.board?.toLowerCase().includes(q) ?? false)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'highest') {
        return (b.summary.overallAccuracyPct ?? -1) - (a.summary.overallAccuracyPct ?? -1);
      }
      if (sortBy === 'lowest') {
        return (a.summary.overallAccuracyPct ?? 999) - (b.summary.overallAccuracyPct ?? 999);
      }
      return b.takenAt.localeCompare(a.takenAt);
    });
  }, [exams, query, sortBy]);

  // Metricas de resumo (3 indicadores objetivos)
  const totalExams = exams.length;
  const totalQuestions = exams.reduce((acc, e) => acc + e.summary.totalQuestions, 0);
  const evaluatedWithAcc = exams.filter((e) => e.summary.overallAccuracyPct !== null);
  const avgAccuracy =
    evaluatedWithAcc.length > 0
      ? evaluatedWithAcc.reduce((acc, e) => acc + (e.summary.overallAccuracyPct ?? 0), 0) /
        evaluatedWithAcc.length
      : null;

  // Serie cronologica para aba Evolucao
  const evolutionSeries = initialEvolution;

  function openEditModal(exam: ExamListItemAssessmentDto) {
    setFeedbackError(null);
    setEditingExam(exam);
    setEditName(exam.name);
    setEditContest(exam.contestName ?? '');
    setEditBoard(exam.board ?? '');
    setEditDate(exam.takenAt);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingExam || !editName.trim()) return;
    const targetExam = editingExam;
    const nextName = editName.trim();
    const nextContest = editContest.trim() || null;
    const nextBoard = editBoard.trim() || null;
    const nextDate = editDate;
    const previousExams = exams;

    setIsSavingEdit(true);
    setFeedbackError(null);
    // Atualizacao otimista imediata com rollback em caso de erro
    setExams((prev) =>
      prev.map((item) =>
        item.id === targetExam.id
          ? {
              ...item,
              name: nextName,
              contestName: nextContest,
              board: nextBoard,
              takenAt: nextDate,
            }
          : item,
      ),
    );
    setEditingExam(null);

    try {
      const res = await fetch(`/api/history/${targetExam.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nextName,
          contestName: nextContest,
          board: nextBoard,
          takenAt: nextDate,
        }),
      });
      if (!res.ok) {
        setExams(previousExams);
        setFeedbackError('Não foi possível atualizar as informações da prova.');
        return;
      }
      startRefreshTransition(() => {
        router.refresh();
      });
    } catch {
      setExams(previousExams);
      setFeedbackError('Erro ao salvar alterações. Tente novamente.');
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingExam) return;
    const targetExam = deletingExam;
    const previousExams = exams;

    setIsDeleting(true);
    setFeedbackError(null);
    setExams((prev) => prev.filter((item) => item.id !== targetExam.id));
    setDeletingExam(null);

    try {
      const res = await fetch(`/api/history/${targetExam.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      if (!res.ok) {
        setExams(previousExams);
        setFeedbackError('Não foi possível excluir a prova. Tente novamente.');
        return;
      }
      startRefreshTransition(() => {
        router.refresh();
      });
    } catch {
      setExams(previousExams);
      setFeedbackError('Erro de comunicação ao excluir a prova.');
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Topo */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Minhas Provas
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Acompanhe suas provas realizadas, confira resultados e veja sua evolução.
          </p>
        </div>

        <Link
          href="/provas/nova"
          className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)] sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Adicionar Prova
        </Link>
      </div>

      {feedbackError ? (
        <Alert variant="error" role="alert">
          {feedbackError}
        </Alert>
      ) : null}

      {/* Estado vazio */}
      {totalExams === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]">
              <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
              Você ainda não registrou nenhuma prova
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">
              Adicione sua primeira prova ou simulado para ver seu resultado automático por matéria
              e assunto.
            </p>
            <Link
              href="/provas/nova"
              className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Adicionar minha primeira prova
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Faixa de resumo enxuta (3 indicadores Prism) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="prism-surface rounded-[var(--radius-lg)] px-5 py-4">
              <p className="text-xs font-medium text-[var(--text-secondary)]">Provas registradas</p>
              <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {totalExams}
              </p>
            </div>
            <div className="prism-surface rounded-[var(--radius-lg)] px-5 py-4">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Aproveitamento médio
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {formatPctHuman(avgAccuracy)}
              </p>
            </div>
            <div className="prism-surface rounded-[var(--radius-lg)] px-5 py-4">
              <p className="text-xs font-medium text-[var(--text-secondary)]">Total de questões</p>
              <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {totalQuestions.toLocaleString('pt-BR')}
              </p>
            </div>
          </div>

          {/* Pill Tabs apenas quando houver >= 2 provas */}
          {totalExams >= 2 ? (
            <div
              role="tablist"
              aria-label="Visualização das provas"
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'lista'}
                onClick={() => setActiveTab('lista')}
                className={`rounded-[var(--radius-pill)] px-4 py-1.5 text-sm font-medium transition-all ${
                  activeTab === 'lista'
                    ? 'bg-[var(--brand-primary)] text-white shadow-[0_2px_10px_-2px_var(--accent-prism-glow)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Lista de Provas
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'evolucao'}
                onClick={() => setActiveTab('evolucao')}
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-4 py-1.5 text-sm font-medium transition-all ${
                  activeTab === 'evolucao'
                    ? 'bg-[var(--brand-primary)] text-white shadow-[0_2px_10px_-2px_var(--accent-prism-glow)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
                Evolução
              </button>
            </div>
          ) : null}

          {activeTab === 'evolucao' && totalExams >= 2 ? (
            <div className="space-y-4">
              <EvolutionChartPanel evolution={evolutionSeries} />
              <p className="text-xs text-[var(--text-secondary)]">
                Provas com sistemas de pontuação diferentes são comparadas pelo aproveitamento
                percentual para manter uma leitura justa da sua evolução.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Busca + Ordenacao */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <Input
                    type="text"
                    role="searchbox"
                    aria-label="Buscar prova por nome, concurso ou banca"
                    placeholder="Buscar por nome da prova, concurso ou banca..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <select
                  aria-label="Ordenar provas"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="recent">Mais recentes</option>
                  <option value="highest">Maior aproveitamento</option>
                  <option value="lowest">Menor aproveitamento</option>
                </select>
              </div>

              {filteredExams.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                    Nenhuma prova encontrada para &ldquo;{query}&rdquo;.
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-3">
                  {filteredExams.map((exam) => {
                    const statusMeta = formatExamStatusHuman(exam.status);
                    const isCompleted = statusMeta.label === 'Concluída';
                    const contextParts = [
                      exam.contestName,
                      exam.board,
                      formatIsoDatePtBr(exam.takenAt),
                    ].filter(Boolean);

                    const countsParts = [
                      `${exam.summary.correctCount} ${exam.summary.correctCount === 1 ? 'acerto' : 'acertos'}`,
                      `${exam.summary.incorrectCount} ${exam.summary.incorrectCount === 1 ? 'erro' : 'erros'}`,
                      `${exam.summary.blankCount} em branco`,
                    ];
                    if (exam.summary.voidCount > 0) {
                      countsParts.push(
                        `${exam.summary.voidCount} ${exam.summary.voidCount === 1 ? 'anulada' : 'anuladas'}`,
                      );
                    }
                    if (exam.summary.pendingCount > 0) {
                      countsParts.push(
                        `${exam.summary.pendingCount} ${exam.summary.pendingCount === 1 ? 'pendente' : 'pendentes'}`,
                      );
                    }

                    return (
                      <div
                        key={exam.id}
                        className="prism-surface rounded-[var(--radius-lg)] p-4 hover:border-[var(--brand-primary)] sm:p-5"
                      >
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/provas/${exam.id}`}
                                className="truncate text-base font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
                              >
                                {exam.name}
                              </Link>
                              <Badge variant={statusMeta.variant}>
                                {isCompleted ? (
                                  <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
                                )}
                                {statusMeta.label}
                              </Badge>
                            </div>

                            <p className="text-xs text-[var(--text-secondary)]">
                              {contextParts.join(' · ')}
                            </p>

                            <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                              {countsParts.join(' · ')} ({exam.summary.totalQuestions} questões)
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                            <div className="flex items-center gap-5 tabular-nums">
                              <div className="text-left sm:text-right">
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  Aproveitamento
                                </p>
                                <p className="text-lg font-semibold text-[var(--text-primary)]">
                                  {formatPctHuman(exam.summary.overallAccuracyPct)}
                                </p>
                              </div>
                              <div className="text-left sm:text-right">
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  Pontuação
                                </p>
                                <p className="text-sm font-medium text-[var(--text-primary)]">
                                  {formatScoreHuman(exam.summary.netScore)} /{' '}
                                  {formatScoreHuman(exam.summary.maxPossibleScore)}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/provas/${exam.id}`}
                                className="inline-flex h-9 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                              >
                                {isCompleted ? 'Ver Resultado' : 'Continuar'}
                              </Link>

                              <div className="relative">
                                <button
                                  type="button"
                                  aria-label={`Ações para ${exam.name}`}
                                  aria-expanded={openMenuId === exam.id}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setOpenMenuId((prev) => (prev === exam.id ? null : exam.id));
                                  }}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
                                >
                                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                </button>

                                {openMenuId === exam.id ? (
                                  <div
                                    role="menu"
                                    onClick={(ev) => ev.stopPropagation()}
                                    className="absolute right-0 z-20 mt-1 w-48 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
                                  >
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        openEditModal(exam);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                                    >
                                      <Pencil className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                      Editar informações
                                    </button>
                                    <Link
                                      href={`/provas/${exam.id}?aba=questoes`}
                                      role="menuitem"
                                      onClick={() => setOpenMenuId(null)}
                                      className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                      Corrigir respostas
                                    </Link>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setDeletingExam(exam);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--status-incorrect-fg)] hover:bg-[var(--bg-surface-subtle)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      Excluir prova
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal: Editar informacoes */}
      <Dialog
        open={Boolean(editingExam)}
        onClose={() => setEditingExam(null)}
        title="Editar informações da prova"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="edit-exam-name"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Nome da prova
            </label>
            <Input
              id="edit-exam-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-exam-contest"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Concurso / Cargo
              </label>
              <Input
                id="edit-exam-contest"
                value={editContest}
                onChange={(e) => setEditContest(e.target.value)}
                placeholder="Ex.: INSS — Técnico"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="edit-exam-board"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Banca
              </label>
              <Input
                id="edit-exam-board"
                value={editBoard}
                onChange={(e) => setEditBoard(e.target.value)}
                placeholder="Ex.: Cebraspe"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="edit-exam-date"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Data de realização
            </label>
            <Input
              id="edit-exam-date"
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingExam(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSavingEdit}>
              {isSavingEdit ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Salvar alterações
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal: Excluir prova */}
      <Dialog
        open={Boolean(deletingExam)}
        onClose={() => setDeletingExam(null)}
        title="Excluir prova"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Tem certeza que deseja excluir{' '}
            <strong className="text-[var(--text-primary)]">{deletingExam?.name}</strong>? Essa ação
            remove permanentemente as respostas e os resultados desta prova.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeletingExam(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Excluir prova
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
