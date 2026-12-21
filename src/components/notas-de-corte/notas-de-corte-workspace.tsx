'use client';

import * as React from 'react';
import { ExternalLink, Info, Loader2, MapPin, Target } from 'lucide-react';
import {
  formatScoreValue,
  OBSERVATION_TYPE_LABELS,
  SCORE_SCOPE_LABELS,
  VERIFICATION_STATUS_META,
} from '@/components/simulator/simulator-formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { ObservationType, VerificationStatus } from '@/modules/cutoff-simulator/contract';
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

function sanitizeTechnicalEnums(text: string): string {
  return text
    .replace(/\bOBJECTIVE\b/g, SCORE_SCOPE_LABELS.OBJECTIVE)
    .replace(/\bSTAGE_SCORE\b/g, SCORE_SCOPE_LABELS.STAGE_SCORE)
    .replace(/\bFINAL_WEIGHTED\b/g, SCORE_SCOPE_LABELS.FINAL_WEIGHTED)
    .replace(/\bDISCURSIVE\b/g, SCORE_SCOPE_LABELS.DISCURSIVE)
    .replace(/\bTITLES\b/g, SCORE_SCOPE_LABELS.TITLES)
    .replace(/\bPRACTICAL\b/g, SCORE_SCOPE_LABELS.PRACTICAL);
}

export function NotasDeCorteWorkspace({
  initialContests,
  initialUserExams,
  preselectedExamId,
}: NotasDeCorteWorkspaceProps) {
  const [scoreMode, setScoreMode] = React.useState<'EXAM' | 'MANUAL'>(() =>
    preselectedExamId || initialUserExams.length > 0 ? 'EXAM' : 'MANUAL',
  );
  const [sourceExamId, setSourceExamId] = React.useState<string>(
    () => preselectedExamId ?? initialUserExams[0]?.examId ?? '',
  );
  const [manualScore, setManualScore] = React.useState('');
  const [selectedContestId, setSelectedContestId] = React.useState<string>(
    () => initialContests[0]?.id ?? '',
  );
  const [selectedRoleId, setSelectedRoleId] = React.useState<string>(
    () => initialContests[0]?.roles[0]?.id ?? '',
  );
  const [selectedLocalityId, setSelectedLocalityId] = React.useState('');
  const [selectedModalityId, setSelectedModalityId] = React.useState('');

  const [isSimulating, setIsSimulating] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<SimulationResultDto | null>(null);

  const activeContest = React.useMemo(
    () => initialContests.find((c) => c.id === selectedContestId) ?? null,
    [initialContests, selectedContestId],
  );

  function handleContestChange(nextContestId: string) {
    setSelectedContestId(nextContestId);
    const found = initialContests.find((c) => c.id === nextContestId);
    setSelectedRoleId(found?.roles[0]?.id ?? '');
    setSelectedLocalityId('');
    setSelectedModalityId('');
    setResult(null);
  }

  async function handleSimulate(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!selectedContestId || !selectedRoleId) {
      setErrorMessage('Selecione o concurso e o cargo para consultar as notas de corte.');
      return;
    }

    const payload: Record<string, unknown> = {
      contestId: selectedContestId,
      roleId: selectedRoleId,
      scoreScope: 'OBJECTIVE',
      ...(selectedLocalityId ? { localityId: selectedLocalityId } : {}),
      ...(selectedModalityId ? { modalityId: selectedModalityId } : {}),
    };

    if (scoreMode === 'EXAM') {
      if (!sourceExamId) {
        setErrorMessage('Selecione uma prova realizada ou informe sua nota manualmente.');
        return;
      }
      payload.sourceExamId = sourceExamId;
    } else {
      const parsed = Number(manualScore.replace(',', '.'));
      if (!Number.isFinite(parsed)) {
        setErrorMessage('Informe uma pontuação numérica válida.');
        return;
      }
      payload.manualScore = parsed;
    }

    setIsSimulating(true);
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
      if (!res.ok || !json.ok || !json.data?.result) {
        setErrorMessage(json.error?.message ?? 'Não foi possível consultar as notas de corte.');
        setResult(null);
        return;
      }
      setResult(json.data.result);
    } catch {
      setErrorMessage('Erro de comunicação ao consultar notas de corte.');
    } finally {
      setIsSimulating(false);
    }
  }

  const validLocalityComparisons = React.useMemo(() => {
    if (!result) return [];
    return result.localityComparison.filter(
      (loc) => loc.referenceScore !== null && loc.dataAvailabilityStatus !== 'NOT_RESEARCHED',
    );
  }, [result]);

  const hiddenLocalitiesCount = result
    ? result.localityComparison.length - validLocalityComparisons.length
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Notas de Corte
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Consulte notas de corte históricas verificadas para contextualizar seu desempenho. Os
          valores são referenciais de edições anteriores e não garantem aprovação futura.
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
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleSimulate} className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScoreMode('EXAM')}
                    disabled={initialUserExams.length === 0}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      scoreMode === 'EXAM'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Usar prova realizada
                  </button>
                  <button
                    type="button"
                    onClick={() => setScoreMode('MANUAL')}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      scoreMode === 'MANUAL'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Informar nota manualmente
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {scoreMode === 'EXAM' ? (
                    <div className="space-y-1">
                      <label htmlFor="nc-exam" className="block text-xs font-medium">
                        Sua prova
                      </label>
                      <select
                        id="nc-exam"
                        value={sourceExamId}
                        onChange={(e) => setSourceExamId(e.target.value)}
                        className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                      >
                        {initialUserExams.map((ex) => (
                          <option key={ex.examId} value={ex.examId}>
                            {ex.name} ({formatScoreValue(ex.netScore)} pts)
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label htmlFor="nc-manual" className="block text-xs font-medium">
                        Sua pontuação
                      </label>
                      <Input
                        id="nc-manual"
                        type="number"
                        step="0.01"
                        placeholder="Ex.: 82.50"
                        value={manualScore}
                        onChange={(e) => setManualScore(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label htmlFor="nc-contest" className="block text-xs font-medium">
                      Concurso
                    </label>
                    <select
                      id="nc-contest"
                      value={selectedContestId}
                      onChange={(e) => handleContestChange(e.target.value)}
                      className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                    >
                      {initialContests.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.examYear})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="nc-role" className="block text-xs font-medium">
                      Cargo
                    </label>
                    <select
                      id="nc-role"
                      value={selectedRoleId}
                      onChange={(e) => setSelectedRoleId(e.target.value)}
                      className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                    >
                      {(activeContest?.roles ?? []).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <Button type="submit" disabled={isSimulating} className="w-full">
                      {isSimulating ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Target className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      )}
                      Consultar notas de corte
                    </Button>
                  </div>
                </div>

                {activeContest &&
                (activeContest.localities.length > 0 || activeContest.modalities.length > 0) ? (
                  <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="nc-locality" className="block text-xs font-medium">
                        Localidade de lotação (opcional)
                      </label>
                      <select
                        id="nc-locality"
                        value={selectedLocalityId}
                        onChange={(e) => setSelectedLocalityId(e.target.value)}
                        className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs"
                      >
                        <option value="">Todas as localidades</option>
                        {activeContest.localities.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                            {l.stateCode ? ` (${l.stateCode})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="nc-modality" className="block text-xs font-medium">
                        Modalidade de concorrência (opcional)
                      </label>
                      <select
                        id="nc-modality"
                        value={selectedModalityId}
                        onChange={(e) => setSelectedModalityId(e.target.value)}
                        className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs"
                      >
                        <option value="">Todas as modalidades</option>
                        {activeContest.modalities.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : null}
              </form>
            </CardContent>
          </Card>

          {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}

          {result ? (
            <div className="space-y-6">
              {result.autoMatchWarning ? (
                <Alert variant="warning">{sanitizeTechnicalEnums(result.autoMatchWarning)}</Alert>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Comparação com referências históricas
                    {activeContest ? ` — ${activeContest.name} (${activeContest.examYear})` : ''}
                  </CardTitle>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Sua pontuação:{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {formatScoreValue(result.inputSummary.scoreValue)} pts
                    </strong>
                  </p>
                </CardHeader>
                <CardContent>
                  {result.comparisons.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)]">
                      Não há referências históricas registradas para os filtros selecionados.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            <th className="py-2 pr-3 font-medium">Tipo de referência</th>
                            <th className="py-2 pr-3 font-medium">Localidade / Lotação</th>
                            <th className="py-2 pr-3 font-medium">Modalidade</th>
                            <th className="py-2 pr-3 text-right font-medium">Nota histórica</th>
                            <th className="py-2 pr-3 text-right font-medium">Diferença</th>
                            <th className="py-2 pr-3 font-medium">Confiabilidade</th>
                            <th className="py-2 font-medium">Fonte</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                          {result.comparisons.map((item) => {
                            const obs = item.observation;
                            const verMeta =
                              VERIFICATION_STATUS_META[
                                obs.verificationStatus as VerificationStatus
                              ] ?? VERIFICATION_STATUS_META.PENDING_REVIEW;
                            const diff = item.pointDifference;
                            const diffClass =
                              diff === null
                                ? 'text-[var(--text-secondary)]'
                                : diff >= 0
                                  ? 'font-semibold text-[var(--status-correct-fg)]'
                                  : 'font-semibold text-[var(--status-incorrect-fg)]';
                            return (
                              <tr key={obs.id}>
                                <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                                  {OBSERVATION_TYPE_LABELS[obs.observationType]}
                                </td>
                                <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                                  {obs.localityName}
                                </td>
                                <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                                  {obs.modalityName}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-semibold text-[var(--text-primary)]">
                                  {formatScoreValue(obs.scoreValue)}
                                </td>
                                <td className={`py-2.5 pr-3 text-right ${diffClass}`}>
                                  {diff === null
                                    ? '—'
                                    : `${diff > 0 ? '+' : ''}${formatScoreValue(diff)}`}
                                </td>
                                <td className="py-2.5 pr-3">
                                  <Badge variant={verMeta.variant}>{verMeta.label}</Badge>
                                </td>
                                <td className="py-2.5">
                                  {obs.sourceUrl ? (
                                    <a
                                      href={obs.sourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[var(--brand-primary)] hover:underline"
                                    >
                                      {obs.sourceTitle ?? 'Documento'}
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    <span className="text-[var(--text-secondary)]">
                                      {obs.sourceTitle ?? '—'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {validLocalityComparisons.length > 0 ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <MapPin className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                      Localidades com dados disponíveis
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {validLocalityComparisons.map((loc) => {
                        const diff = loc.pointDifference;
                        return (
                          <div
                            key={`${loc.localityId}-${loc.modalityName}`}
                            className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5"
                          >
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {loc.localityName}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {loc.modalityName}
                              {loc.immediateVacancies !== null
                                ? ` · ${loc.immediateVacancies} vaga(s)`
                                : ''}
                            </p>
                            <div className="mt-2 flex items-baseline justify-between tabular-nums">
                              <span className="text-xs text-[var(--text-secondary)]">
                                Corte: <strong>{formatScoreValue(loc.referenceScore)}</strong>
                              </span>
                              {diff !== null ? (
                                <span
                                  className={`text-xs font-semibold ${
                                    diff >= 0
                                      ? 'text-[var(--status-correct-fg)]'
                                      : 'text-[var(--status-incorrect-fg)]'
                                  }`}
                                >
                                  {diff > 0 ? '+' : ''}
                                  {formatScoreValue(diff)} pts
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {hiddenLocalitiesCount > 0 ? (
                      <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Cobertura histórica parcial: {hiddenLocalitiesCount} outra(s) localidade(s)
                        ainda sem dados publicados.
                      </p>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}

              {result.rankEstimation.available ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Estimativa de classificação histórica
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-[var(--text-secondary)]">
                    <p>
                      Faixa estimada:{' '}
                      <strong className="text-[var(--text-primary)] tabular-nums">
                        {result.rankEstimation.estimatedRankMin}º a{' '}
                        {result.rankEstimation.estimatedRankMax}º
                      </strong>{' '}
                      (baseada em {result.rankEstimation.sampleSize} registros históricos).
                    </p>
                  </CardContent>
                </Card>
              ) : null}

              {result.summonsScenario.scenarioCode !== 'INSUFFICIENT_HISTORY' &&
              result.summonsScenario.events.length > 0 ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Histórico de convocações e nomeações
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {result.summonsScenario.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-3"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">{ev.label}</p>
                          <p className="text-[var(--text-secondary)]">
                            {ev.eventDate ?? 'Data não informada'}
                            {ev.reachedRankPosition
                              ? ` · Até ${ev.reachedRankPosition}º colocado`
                              : ''}
                          </p>
                        </div>
                        {ev.summonedCount !== null ? (
                          <Badge variant="info">{ev.summonedCount} convocado(s)</Badge>
                        ) : null}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : null}

              {result.editionSeries.length > 0 ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Comparação entre edições</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            <th className="py-2 pr-3 font-medium">Ano</th>
                            <th className="py-2 pr-3 font-medium">Concurso</th>
                            <th className="py-2 pr-3 font-medium">Localidade / Lotação</th>
                            <th className="py-2 pr-3 font-medium">Tipo de referência</th>
                            <th className="py-2 text-right font-medium">Nota histórica</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                          {result.editionSeries.map((ed, idx) => (
                            <tr key={`${ed.contestId}-${idx}`}>
                              <td className="py-2.5 pr-3 font-semibold text-[var(--text-primary)]">
                                {ed.examYear}
                              </td>
                              <td className="py-2.5 pr-3 text-[var(--text-primary)]">
                                {ed.contestName}
                              </td>
                              <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                                {ed.localityName}
                              </td>
                              <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                                {OBSERVATION_TYPE_LABELS[ed.observationType as ObservationType] ??
                                  ed.observationType}
                              </td>
                              <td className="py-2.5 text-right font-semibold text-[var(--text-primary)]">
                                {formatScoreValue(ed.scoreValue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
