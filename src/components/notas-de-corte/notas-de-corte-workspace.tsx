'use client';

import * as React from 'react';
import { CheckCircle2, ExternalLink, Info, Loader2, Search, ShieldCheck } from 'lucide-react';
import {
  formatScoreValue,
  OBSERVATION_TYPE_LABELS,
  SCORE_SCOPE_LABELS,
  VERIFICATION_STATUS_META,
} from '@/components/simulator/simulator-formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { VerificationStatus } from '@/modules/cutoff-simulator/contract';
import {
  buildCutoffRankingView,
  type RankingSortOption,
} from '@/modules/cutoff-simulator/ranking-view';
import type {
  HistoricalContestCatalogItemDto,
  SimulationResultDto,
  UserExamScoreOptionDto,
} from '@/modules/cutoff-simulator/service';

interface NotasDeCorteWorkspaceProps {
  initialContests: HistoricalContestCatalogItemDto[];
  initialUserExams: UserExamScoreOptionDto[];
  preselectedExamId: string | null;
}

interface RoleGroupOption {
  key: string;
  label: string;
  institution: string;
  roleName: string;
  contestIds: string[];
  editions: Array<{ contestId: string; label: string; examYear: number }>;
}

function sanitizeTechnicalEnums(text: string): string {
  return text
    .replace(/\bOBJECTIVE\b/g, SCORE_SCOPE_LABELS.OBJECTIVE)
    .replace(/\bSTAGE_SCORE\b/g, SCORE_SCOPE_LABELS.STAGE_SCORE)
    .replace(/\bFINAL_WEIGHTED\b/g, SCORE_SCOPE_LABELS.FINAL_WEIGHTED)
    .replace(/\bDISCURSIVE\b/g, SCORE_SCOPE_LABELS.DISCURSIVE)
    .replace(/\bTITLES\b/g, SCORE_SCOPE_LABELS.TITLES)
    .replace(/\bPRACTICAL\b/g, SCORE_SCOPE_LABELS.PRACTICAL);
}

function buildRoleGroups(contests: HistoricalContestCatalogItemDto[]): RoleGroupOption[] {
  const map = new Map<string, RoleGroupOption>();
  for (const contest of contests) {
    const instLabel = contest.institutionAcronym || contest.institution;
    for (const role of contest.roles) {
      const normalizedRole = role.name.trim().toLowerCase();
      const key = `${contest.institution.trim().toLowerCase()}::${normalizedRole}`;
      const existing = map.get(key);
      const editionEntry = {
        contestId: contest.id,
        label: `${contest.name} (${contest.examYear})`,
        examYear: contest.examYear,
      };
      if (existing) {
        if (!existing.contestIds.includes(contest.id)) {
          existing.contestIds.push(contest.id);
          existing.editions.push(editionEntry);
        }
      } else {
        map.set(key, {
          key,
          label: `${instLabel} — ${role.name}`,
          institution: contest.institution,
          roleName: role.name,
          contestIds: [contest.id],
          editions: [editionEntry],
        });
      }
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      editions: g.editions.sort((a, b) => b.examYear - a.examYear),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

export function NotasDeCorteWorkspace({
  initialContests,
  initialUserExams,
  preselectedExamId,
}: NotasDeCorteWorkspaceProps) {
  const roleGroups = React.useMemo(() => buildRoleGroups(initialContests), [initialContests]);

  const [scoreMode, setScoreMode] = React.useState<'EXAM' | 'MANUAL'>(() =>
    preselectedExamId || initialUserExams.length > 0 ? 'EXAM' : 'MANUAL',
  );
  const [sourceExamId, setSourceExamId] = React.useState<string>(
    () => preselectedExamId ?? initialUserExams[0]?.examId ?? '',
  );
  const [manualScore, setManualScore] = React.useState('62');
  const [manualMaxScore, setManualMaxScore] = React.useState('120');

  const [selectedRoleGroupKey, setSelectedRoleGroupKey] = React.useState<string>(
    () => roleGroups[0]?.key ?? '',
  );
  const [selectedEditionContestId, setSelectedEditionContestId] = React.useState<string>('ALL');

  // Filtros secundarios
  const [localityQuery, setLocalityQuery] = React.useState('');
  const [modalityFilter, setModalityFilter] = React.useState('');
  const [obsTypeFilter, setObsTypeFilter] = React.useState('');
  const [bandFilter, setBandFilter] = React.useState<'ALL' | 'ABOVE' | 'NEAR'>('ALL');
  const [yearPillFilter, setYearPillFilter] = React.useState<number | null>(null);
  const [sortBy, setSortBy] = React.useState<RankingSortOption>('most_competitive');

  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [simResult, setSimResult] = React.useState<SimulationResultDto | null>(null);

  const activeGroup = React.useMemo(
    () => roleGroups.find((g) => g.key === selectedRoleGroupKey) ?? null,
    [roleGroups, selectedRoleGroupKey],
  );

  // Consulta reativa automatica
  React.useEffect(() => {
    if (initialContests.length === 0) return;

    const payload: Record<string, unknown> = {
      scoreScope: 'OBJECTIVE',
      contestId: selectedEditionContestId === 'ALL' ? null : selectedEditionContestId,
      roleId: null,
      localityId: null,
      modalityId: null,
    };

    if (scoreMode === 'EXAM') {
      if (!sourceExamId) return;
      payload.sourceExamId = sourceExamId;
    } else {
      const parsedScore = Number(manualScore.replace(',', '.'));
      const parsedMax = Number(manualMaxScore.replace(',', '.'));
      if (!Number.isFinite(parsedScore)) return;
      payload.manualScore = parsedScore;
      if (Number.isFinite(parsedMax) && parsedMax > 0) {
        payload.manualMaxScore = parsedMax;
      }
    }

    let cancelled = false;
    const timer = setTimeout(
      async () => {
        setIsLoading(true);
        setErrorMessage(null);
        try {
          const res = await fetch('/api/simulator/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const json = (await res.json()) as {
            ok: boolean;
            data?: { result: SimulationResultDto };
            error?: { message: string };
          };
          if (cancelled) return;
          if (!res.ok || !json.ok || !json.data?.result) {
            setErrorMessage(json.error?.message ?? 'Não foi possível consultar as notas de corte.');
            setSimResult(null);
            return;
          }
          setSimResult(json.data.result);
        } catch {
          if (!cancelled) {
            setErrorMessage('Erro de comunicação ao consultar notas de corte.');
          }
        } finally {
          if (!cancelled) setIsLoading(false);
        }
      },
      scoreMode === 'MANUAL' ? 320 : 0,
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    initialContests.length,
    scoreMode,
    sourceExamId,
    manualScore,
    manualMaxScore,
    selectedEditionContestId,
  ]);

  // Filtra comparacoes pelo Orgao / Cargo selecionado
  const scopedComparisons = React.useMemo(() => {
    if (!simResult) return [];
    if (!activeGroup) return simResult.comparisons;
    const instTarget = activeGroup.institution.trim().toLowerCase();
    const roleTarget = activeGroup.roleName.trim().toLowerCase();
    return simResult.comparisons.filter(
      (c) =>
        c.observation.institution.trim().toLowerCase() === instTarget &&
        c.observation.roleName.trim().toLowerCase() === roleTarget,
    );
  }, [simResult, activeGroup]);

  const availableModalities = React.useMemo(() => {
    const set = new Set<string>();
    for (const c of scopedComparisons) {
      if (c.observation.observationType !== 'MINIMUM_PASSING_SCORE') {
        set.add(c.observation.modalityName);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [scopedComparisons]);

  const availableObsTypes = React.useMemo(() => {
    const set = new Set<string>();
    for (const c of scopedComparisons) {
      if (c.observation.observationType !== 'MINIMUM_PASSING_SCORE') {
        set.add(c.observation.observationType);
      }
    }
    return Array.from(set);
  }, [scopedComparisons]);

  const rankingView = React.useMemo(
    () =>
      buildCutoffRankingView({
        comparisons: scopedComparisons,
        userMaxScore: simResult?.inputSummary.maxScore ?? null,
        sortBy,
        bandFilter,
        yearFilter: yearPillFilter,
        localityQuery,
        modalityFilter,
        observationTypeFilter: obsTypeFilter,
      }),
    [
      scopedComparisons,
      simResult?.inputSummary.maxScore,
      sortBy,
      bandFilter,
      yearPillFilter,
      localityQuery,
      modalityFilter,
      obsTypeFilter,
    ],
  );

  const userScore = simResult?.inputSummary.scoreValue ?? null;
  const userMaxScore = simResult?.inputSummary.maxScore ?? null;

  return (
    <div className="space-y-6">
      {/* Cabecalho */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Notas de Corte
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Compare sua nota com cortes históricos verificados e descubra em quais localidades você
          estaria mais competitivo.
        </p>
      </div>

      {initialContests.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-[var(--text-secondary)]">
            Ainda não há concursos históricos cadastrados para consulta.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* BLOCO 1 — BARRA DE CONSULTA INTELIGENTE (COMPACTA E REATIVA) */}
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 text-xs">
                  <button
                    type="button"
                    disabled={initialUserExams.length === 0}
                    onClick={() => setScoreMode('EXAM')}
                    className={`rounded-[var(--radius-pill)] px-3 py-1 font-medium transition-all disabled:opacity-50 ${
                      scoreMode === 'EXAM'
                        ? 'bg-[var(--brand-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Usar prova realizada
                  </button>
                  <button
                    type="button"
                    onClick={() => setScoreMode('MANUAL')}
                    className={`rounded-[var(--radius-pill)] px-3 py-1 font-medium transition-all ${
                      scoreMode === 'MANUAL'
                        ? 'bg-[var(--brand-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Informar nota manualmente
                  </button>
                </div>

                {isLoading ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" />
                    Atualizando...
                  </span>
                ) : null}
              </div>

              {/* Linha principal: 3 controles limpos */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {scoreMode === 'EXAM' ? (
                  <div className="space-y-1">
                    <label htmlFor="nc-exam" className="block text-xs font-medium">
                      Sua prova
                    </label>
                    <select
                      id="nc-exam"
                      value={sourceExamId}
                      onChange={(e) => setSourceExamId(e.target.value)}
                      className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                    >
                      {initialUserExams.map((ex) => (
                        <option key={ex.examId} value={ex.examId}>
                          {ex.name} — {formatScoreValue(ex.netScore)} /{' '}
                          {formatScoreValue(ex.maxPossibleScore)} pts
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="nc-manual-score" className="block text-xs font-medium">
                        Sua nota
                      </label>
                      <Input
                        id="nc-manual-score"
                        type="number"
                        step="0.01"
                        value={manualScore}
                        onChange={(e) => setManualScore(e.target.value)}
                        placeholder="Ex.: 62"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="nc-manual-max" className="block text-xs font-medium">
                        Nota máxima
                      </label>
                      <Input
                        id="nc-manual-max"
                        type="number"
                        step="1"
                        value={manualMaxScore}
                        onChange={(e) => setManualMaxScore(e.target.value)}
                        placeholder="Ex.: 120"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="nc-role-group" className="block text-xs font-medium">
                    Órgão / Cargo
                  </label>
                  <select
                    id="nc-role-group"
                    value={selectedRoleGroupKey}
                    onChange={(e) => {
                      setSelectedRoleGroupKey(e.target.value);
                      setSelectedEditionContestId('ALL');
                      setYearPillFilter(null);
                    }}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    {roleGroups.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="nc-edition" className="block text-xs font-medium">
                    Edição
                  </label>
                  <select
                    id="nc-edition"
                    value={selectedEditionContestId}
                    onChange={(e) => {
                      setSelectedEditionContestId(e.target.value);
                      setYearPillFilter(null);
                    }}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="ALL">Todas as edições compatíveis</option>
                    {(activeGroup?.editions ?? []).map((ed) => (
                      <option key={ed.contestId} value={ed.contestId}>
                        {ed.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Filtros secundarios discretos */}
              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <Input
                    type="text"
                    aria-label="Buscar cidade ou UF"
                    placeholder="Buscar cidade ou UF..."
                    value={localityQuery}
                    onChange={(e) => setLocalityQuery(e.target.value)}
                    className="h-9 pl-8 text-xs"
                  />
                </div>

                <select
                  aria-label="Filtrar por modalidade"
                  value={modalityFilter}
                  onChange={(e) => setModalityFilter(e.target.value)}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="">Todas as modalidades</option>
                  {availableModalities.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filtrar por tipo de referência"
                  value={obsTypeFilter}
                  onChange={(e) => setObsTypeFilter(e.target.value)}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="">Todos os tipos de referência</option>
                  {availableObsTypes.map((t) => (
                    <option key={t} value={t}>
                      {OBSERVATION_TYPE_LABELS[t as keyof typeof OBSERVATION_TYPE_LABELS] ?? t}
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>

          {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}

          {simResult ? (
            <>
              {simResult.autoMatchWarning ? (
                <Alert variant="warning">
                  {sanitizeTechnicalEnums(simResult.autoMatchWarning)}
                </Alert>
              ) : null}

              {/* BLOCO 2 — HERO RESUMO DE COMPETITIVIDADE */}
              <section className="prism-hero p-5 sm:p-6">
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
                  <div className="space-y-1.5 lg:col-span-5">
                    <span className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                      Nota em análise
                    </span>
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                        {formatScoreValue(userScore)}
                      </span>
                      {userMaxScore !== null ? (
                        <span className="text-sm font-medium text-[var(--text-secondary)]">
                          / {formatScoreValue(userMaxScore)} pts
                        </span>
                      ) : (
                        <span className="text-sm font-medium text-[var(--text-secondary)]">
                          pts
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {simResult.inputSummary.sourceExamName
                        ? `Baseado na prova: ${simResult.inputSummary.sourceExamName}`
                        : 'Pontuação informada manualmente'}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3 lg:col-span-7">
                    <div className="rounded-[var(--radius-md)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] p-3.5">
                      <p className="text-2xl font-bold text-[var(--status-correct-fg)] tabular-nums">
                        {rankingView.counts.above}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[var(--status-correct-fg)]">
                        Acima da referência
                      </p>
                    </div>

                    <div
                      title={`Diferença negativa de até ${formatScoreValue(rankingView.nearMarginPoints)} pts (10% da escala)`}
                      className="rounded-[var(--radius-md)] border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] p-3.5"
                    >
                      <p className="text-2xl font-bold text-[var(--status-pending-fg)] tabular-nums">
                        {rankingView.counts.near}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[var(--status-pending-fg)]">
                        Próximo da referência
                      </p>
                    </div>

                    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                      <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                        {rankingView.counts.below}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">
                        Abaixo da referência
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* FAIXA SEPARADA DE CRITERIOS ELIMINATORIOS (NUNCA NA LISTA DE LOCALIDADES) */}
              {rankingView.generalMinimums.length > 0 ||
              rankingView.partialBlockMinimums.length > 0 ? (
                <div className="prism-surface rounded-[var(--radius-md)] p-4">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                        <ShieldCheck
                          className="h-4 w-4 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        Critérios eliminatórios do edital
                      </div>

                      {rankingView.generalMinimums.map((m) => (
                        <div
                          key={m.id}
                          className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums"
                        >
                          <span>
                            Mínimo eliminatório geral ({m.contestName}):{' '}
                            <strong className="text-[var(--text-primary)]">
                              {formatScoreValue(m.scoreValue)} pts
                            </strong>
                          </span>
                          {m.isAchieved !== null && m.pointDifference !== null ? (
                            <Badge variant={m.isAchieved ? 'correct' : 'incorrect'}>
                              <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                              {m.isAchieved ? 'Atingido' : 'Abaixo'} (
                              {m.pointDifference > 0 ? '+' : ''}
                              {formatScoreValue(m.pointDifference)})
                            </Badge>
                          ) : null}
                        </div>
                      ))}

                      {rankingView.partialBlockMinimums.length > 0 ? (
                        <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                          Mínimos por bloco do edital:{' '}
                          {rankingView.partialBlockMinimums
                            .map((p) => `${formatScoreValue(p.scoreValue)} pts`)
                            .join(' e ')}{' '}
                          — conferência por etapa.
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* BLOCO 3 — RANKING DE LOCALIDADES (VISAO UNICA UNIFICADA) */}
              <section aria-labelledby="ranking-heading" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-2">
                    <h2
                      id="ranking-heading"
                      className="text-base font-semibold text-[var(--text-primary)]"
                    >
                      Competitividade por Localidade ({rankingView.items.length}{' '}
                      {rankingView.items.length === 1 ? 'referência' : 'referências'})
                    </h2>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'ALL', label: `Todas (${rankingView.counts.total})` },
                          { id: 'ABOVE', label: `Acima do corte (${rankingView.counts.above})` },
                          { id: 'NEAR', label: `Próximas (${rankingView.counts.near})` },
                        ] as const
                      ).map((pill) => (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setBandFilter(pill.id)}
                          className={`rounded-[var(--radius-pill)] border px-3 py-1 text-xs font-medium transition-colors ${
                            bandFilter === pill.id
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {pill.label}
                        </button>
                      ))}

                      {rankingView.availableYears.length > 1
                        ? rankingView.availableYears.map((yr) => (
                            <button
                              key={yr}
                              type="button"
                              onClick={() => setYearPillFilter((prev) => (prev === yr ? null : yr))}
                              className={`rounded-[var(--radius-pill)] border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                                yearPillFilter === yr
                                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {yr}
                            </button>
                          ))
                        : null}
                    </div>
                  </div>

                  <select
                    aria-label="Ordenar localidades"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as RankingSortOption)}
                    className="h-9 self-start rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] sm:self-center"
                  >
                    <option value="most_competitive">Mais competitivas primeiro</option>
                    <option value="lowest_cutoff">Menor nota de corte</option>
                    <option value="most_recent">Mais recentes</option>
                    <option value="alphabetical">Ordem alfabética</option>
                  </select>
                </div>

                {rankingView.items.length === 0 ? (
                  <Card>
                    <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                      Nenhuma localidade com dados verificados encontrada para os filtros
                      selecionados.
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {rankingView.items.map((item) => {
                      const scaleMax =
                        item.maxScore ??
                        userMaxScore ??
                        Math.max(item.referenceScore, userScore ?? 100, 100);
                      const userPct =
                        userScore !== null && scaleMax > 0
                          ? Math.max(0, Math.min(100, (userScore / scaleMax) * 100))
                          : 0;
                      const cutoffPct =
                        scaleMax > 0
                          ? Math.max(0, Math.min(100, (item.referenceScore / scaleMax) * 100))
                          : 0;
                      const verMeta =
                        VERIFICATION_STATUS_META[item.verificationStatus as VerificationStatus] ??
                        VERIFICATION_STATUS_META.PENDING_REVIEW;

                      const diffBadgeVariant =
                        item.band === 'ABOVE'
                          ? 'correct'
                          : item.band === 'NEAR'
                            ? 'pending'
                            : item.band === 'BELOW'
                              ? 'incorrect'
                              : 'neutral';

                      const bandLabel =
                        item.band === 'ABOVE'
                          ? 'Acima da referência'
                          : item.band === 'NEAR'
                            ? 'Próximo'
                            : item.band === 'BELOW'
                              ? 'Abaixo'
                              : 'Escala distinta';

                      return (
                        <div
                          key={item.id}
                          className="prism-surface rounded-[var(--radius-lg)] p-4 hover:border-[var(--brand-primary)] sm:p-5"
                        >
                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
                            {/* Coluna 1: Identificacao clara */}
                            <div className="min-w-0 space-y-1 lg:col-span-5">
                              <p className="truncate text-base font-semibold text-[var(--text-primary)]">
                                {item.localityPrimary}
                              </p>
                              {item.localitySubtitle ? (
                                <p className="truncate text-xs text-[var(--text-muted)]">
                                  {item.localitySubtitle}
                                </p>
                              ) : null}
                              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-[var(--text-secondary)]">
                                <Badge variant="neutral">{item.contestName}</Badge>
                                <span>·</span>
                                <span>{OBSERVATION_TYPE_LABELS[item.observationType]}</span>
                                <span>·</span>
                                <span>{item.modalityName}</span>
                                {item.applicableVacancies !== null ? (
                                  <>
                                    <span>·</span>
                                    <span className="tabular-nums">
                                      Vagas: {item.applicableVacancies}
                                    </span>
                                  </>
                                ) : null}
                              </div>
                            </div>

                            {/* Coluna 2: Regua de Competitividade */}
                            <div className="space-y-1.5 lg:col-span-4">
                              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
                                <span>Sua nota: {formatScoreValue(userScore)}</span>
                                <span>Corte: {formatScoreValue(item.referenceScore)}</span>
                              </div>
                              <div
                                className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]"
                                aria-hidden="true"
                              >
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    item.band === 'ABOVE'
                                      ? 'bg-[var(--status-correct-fg)]'
                                      : item.band === 'NEAR'
                                        ? 'bg-[var(--status-pending-fg)]'
                                        : 'bg-[var(--brand-primary)]'
                                  }`}
                                  style={{ width: `${userPct}%` }}
                                />
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-[var(--text-primary)]"
                                  style={{ left: `${cutoffPct}%` }}
                                  title={`Corte histórico: ${formatScoreValue(item.referenceScore)} pts`}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                                <span>0</span>
                                <span>{formatScoreValue(scaleMax)} pts</span>
                              </div>
                            </div>

                            {/* Coluna 3: Numeros + Fonte compacta */}
                            <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-3 lg:flex-col lg:items-end">
                              <div className="text-left lg:text-right">
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  Corte histórico
                                </p>
                                <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                                  {formatScoreValue(item.referenceScore)} pts
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant={diffBadgeVariant} className="tabular-nums">
                                  {item.pointDifference !== null
                                    ? `${item.pointDifference > 0 ? '+' : ''}${formatScoreValue(item.pointDifference)} pts · `
                                    : ''}
                                  {bandLabel}
                                </Badge>
                              </div>
                            </div>
                          </div>

                          {/* Rodape discreto do item: Confiabilidade + Ver fonte */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                            <Badge variant={verMeta.variant}>{verMeta.label}</Badge>
                            {item.sourceUrl ? (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline"
                              >
                                Ver fonte
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="text-[var(--text-muted)]">
                                {item.sourceTitle ?? 'Fonte registrada'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Rodape unico de transparencia */}
              <p className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Exibindo apenas localidades com dados verificados. Os valores representam
                  referências históricas de edições anteriores e não constituem probabilidade ou
                  garantia de aprovação futura.
                </span>
              </p>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
