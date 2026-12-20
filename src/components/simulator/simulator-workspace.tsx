'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  ExternalLink,
  History,
  Info,
  Loader2,
  MapPin,
  Scale,
  ShieldCheck,
  Target,
  Upload,
} from 'lucide-react';
import { formatIsoDatePtBr } from '@/components/history/history-formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  HISTORICAL_CONTEST_SCHEMA_VERSION,
  SCORE_SCOPES,
  type ScoreScope,
} from '@/modules/cutoff-simulator/contract';
import { HISTORICAL_CONTEST_MASTER_PROMPT } from '@/modules/cutoff-simulator/master-prompt';
import type {
  HistoricalContestCatalogItemDto,
  HistoricalImportPreviewDto,
  SimulationResultDto,
  UserExamScoreOptionDto,
} from '@/modules/cutoff-simulator/service';
import {
  AVAILABILITY_LABELS,
  formatScoreValue,
  MATCH_LEVEL_META,
  OBSERVATION_TYPE_LABELS,
  SCORE_SCOPE_LABELS,
  SUMMONS_EVENT_LABELS,
  SUMMONS_SCENARIO_META,
  VERIFICATION_STATUS_META,
} from './simulator-formatters';

interface ImportHistoryEntry {
  id: string;
  schemaVersion: string;
  promptVersion: string | null;
  researchedAt: string | null;
  status: string;
  summary: Record<string, unknown> | null;
  createdAt: string;
  committedAt: string | null;
}

interface SimulatorWorkspaceProps {
  initialContests: HistoricalContestCatalogItemDto[];
  initialUserExams: UserExamScoreOptionDto[];
  initialImportHistory: ImportHistoryEntry[];
  preselectedExamId: string | null;
}

type SimulatorTab = 'simulate' | 'database';

export function SimulatorWorkspace({
  initialContests,
  initialUserExams,
  initialImportHistory,
  preselectedExamId,
}: SimulatorWorkspaceProps) {
  const [activeTab, setActiveTab] = React.useState<SimulatorTab>('simulate');
  const [contests, setContests] =
    React.useState<HistoricalContestCatalogItemDto[]>(initialContests);
  const [userExams, setUserExams] = React.useState<UserExamScoreOptionDto[]>(initialUserExams);
  const [importHistory, setImportHistory] =
    React.useState<ImportHistoryEntry[]>(initialImportHistory);

  // Estado do formulario do simulador
  const [scoreMode, setScoreMode] = React.useState<'EXAM' | 'MANUAL'>(() =>
    preselectedExamId ? 'EXAM' : initialUserExams.length > 0 ? 'EXAM' : 'MANUAL',
  );
  const [sourceExamId, setSourceExamId] = React.useState<string>(
    () => preselectedExamId ?? initialUserExams[0]?.examId ?? '',
  );
  const [manualScore, setManualScore] = React.useState('');
  const [manualMaxScore, setManualMaxScore] = React.useState('120');
  const [scoreScope, setScoreScope] = React.useState<ScoreScope>('OBJECTIVE');
  const [contestSearch, setContestSearch] = React.useState('');
  const [selectedContestId, setSelectedContestId] = React.useState<string>(
    () => initialContests[0]?.id ?? '',
  );
  const [selectedRoleId, setSelectedRoleId] = React.useState<string>(
    () => initialContests[0]?.roles[0]?.id ?? '',
  );
  const [selectedLocalityId, setSelectedLocalityId] = React.useState<string>('');
  const [selectedModalityId, setSelectedModalityId] = React.useState<string>('');
  const [isSimulating, setIsSimulating] = React.useState(false);
  const [simError, setSimError] = React.useState<string | null>(null);
  const [simResult, setSimResult] = React.useState<SimulationResultDto | null>(null);

  // Estado da aba Base Historica & Importacao JSON
  const [promptCopied, setPromptCopied] = React.useState(false);
  const [rawJson, setRawJson] = React.useState('');
  const [isPreviewing, setIsPreviewing] = React.useState(false);
  const [isCommitting, setIsCommitting] = React.useState(false);
  const [importError, setImportError] = React.useState<string | null>(null);
  const [importSuccess, setImportSuccess] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<HistoricalImportPreviewDto | null>(null);
  const [targetContestIdForCommit, setTargetContestIdForCommit] = React.useState<string>('');
  const [overrideDuplicateHash, setOverrideDuplicateHash] = React.useState(false);

  const filteredContests = React.useMemo(() => {
    const q = contestSearch.trim().toLowerCase();
    if (!q) return contests;
    return contests.filter((c) =>
      [c.name, c.institution, c.institutionAcronym, c.board]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [contests, contestSearch]);

  const activeContest = React.useMemo(
    () => contests.find((c) => c.id === selectedContestId) ?? null,
    [contests, selectedContestId],
  );

  async function refreshCatalog() {
    const res = await fetch('/api/simulator/catalog', { cache: 'no-store' });
    const json = (await res.json()) as {
      ok: boolean;
      data?: {
        contests: HistoricalContestCatalogItemDto[];
        userExams: UserExamScoreOptionDto[];
        importHistory: ImportHistoryEntry[];
      };
    };
    if (res.ok && json.ok && json.data) {
      setContests(json.data.contests);
      setUserExams(json.data.userExams);
      setImportHistory(json.data.importHistory);
      if (!selectedContestId && json.data.contests[0]) {
        setSelectedContestId(json.data.contests[0].id);
        setSelectedRoleId(json.data.contests[0].roles[0]?.id ?? '');
      }
    }
  }

  function handleSelectContest(nextContestId: string) {
    setSelectedContestId(nextContestId);
    const nextContest = contests.find((c) => c.id === nextContestId);
    setSelectedRoleId(nextContest?.roles[0]?.id ?? '');
    setSelectedLocalityId('');
    setSelectedModalityId('');
  }

  async function handleRunSimulation(event: React.FormEvent) {
    event.preventDefault();
    setSimError(null);
    setIsSimulating(true);

    const payload =
      scoreMode === 'EXAM'
        ? {
            sourceExamId: sourceExamId || null,
            scoreScope,
            contestId: selectedContestId || null,
            roleId: selectedRoleId || null,
            localityId: selectedLocalityId || null,
            modalityId: selectedModalityId || null,
          }
        : {
            manualScore: manualScore.trim() === '' ? null : Number(manualScore.replace(',', '.')),
            manualMaxScore:
              manualMaxScore.trim() === '' ? null : Number(manualMaxScore.replace(',', '.')),
            scoreScope,
            contestId: selectedContestId || null,
            roleId: selectedRoleId || null,
            localityId: selectedLocalityId || null,
            modalityId: selectedModalityId || null,
          };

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
      if (!res.ok || !json.ok || !json.data) {
        setSimError(json.error?.message ?? 'Não foi possível executar a simulação.');
        setSimResult(null);
        return;
      }
      setSimResult(json.data.result);
    } catch {
      setSimError('Falha de rede ao consultar o simulador.');
    } finally {
      setIsSimulating(false);
    }
  }

  async function handleCopyMasterPrompt() {
    try {
      await navigator.clipboard.writeText(HISTORICAL_CONTEST_MASTER_PROMPT);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2500);
    } catch {
      setImportError('Não foi possível copiar automaticamente. Selecione o texto manualmente.');
    }
  }

  async function handlePreviewImport() {
    setImportError(null);
    setImportSuccess(null);
    setPreview(null);
    setOverrideDuplicateHash(false);
    setTargetContestIdForCommit('');
    setIsPreviewing(true);

    try {
      const res = await fetch('/api/simulator/imports/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawJson }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { preview: HistoricalImportPreviewDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setImportError(json.error?.message ?? 'Falha ao validar JSON histórico.');
        return;
      }
      setPreview(json.data.preview);
      if (json.data.preview.matchingExistingContest) {
        setTargetContestIdForCommit(json.data.preview.matchingExistingContest.id);
      }
    } catch {
      setImportError('Falha de conexão ao pré-visualizar importação.');
    } finally {
      setIsPreviewing(false);
    }
  }

  async function handleCommitImport() {
    if (!preview?.previewBatchId) return;
    setImportError(null);
    setIsCommitting(true);

    try {
      const res = await fetch('/api/simulator/imports/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previewBatchId: preview.previewBatchId,
          overrideDuplicateHash,
          allowWarnings: true,
          targetContestId: targetContestIdForCommit || null,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          result: {
            contestId: string;
            contestName: string;
            insertedObservationsCount: number;
            supersededObservationsCount: number;
            insertedEventsCount: number;
            insertedDistributionPointsCount: number;
          };
        };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setImportError(json.error?.message ?? 'Não foi possível confirmar a importação histórica.');
        return;
      }
      const r = json.data.result;
      setImportSuccess(
        `Base atualizada: "${r.contestName}" (${r.insertedObservationsCount} observação(ões), ${r.supersededObservationsCount} supersedida(s), ${r.insertedEventsCount} evento(s) e ${r.insertedDistributionPointsCount} ponto(s) anonimizados).`,
      );
      setPreview(null);
      setRawJson('');
      await refreshCatalog();
      setSelectedContestId(r.contestId);
    } catch {
      setImportError('Falha de conexão ao confirmar importação histórica.');
    } finally {
      setIsCommitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Simulador de Nota de Corte
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Contextualize seu desempenho com referências históricas verificáveis de concursos
            anteriores, localidades, distribuições anonimizadas e convocações.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Áreas do simulador histórico"
          className="flex flex-wrap gap-2"
        >
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'simulate'}
            variant={activeTab === 'simulate' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveTab('simulate')}
          >
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            Simulador
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'database'}
            variant={activeTab === 'database' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveTab('database')}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Base Histórica ({contests.length})
          </Button>
        </div>
      </div>

      <Alert variant="info" className="text-xs">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Transparência e LGPD:</strong> esta ferramenta apresenta exclusivamente
            referências históricas verificáveis e cenários factuais — nunca promessas de aprovação
            ou convocação. Nenhum dado pessoal identificável de candidatos é armazenado na base, e a
            modalidade de concorrência selecionada não é salva no seu perfil.
          </p>
        </div>
      </Alert>

      {activeTab === 'simulate' ? (
        <div className="space-y-6">
          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
              <CardTitle className="text-base">Parâmetros da Simulação</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <form onSubmit={handleRunSimulation} className="space-y-4">
                {simError ? (
                  <Alert variant="error" className="text-xs">
                    {simError}
                  </Alert>
                ) : null}

                {/* Origem da pontuacao */}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={scoreMode === 'EXAM' ? 'primary' : 'secondary'}
                    onClick={() => setScoreMode('EXAM')}
                    disabled={userExams.length === 0}
                  >
                    Usar avaliação realizada ({userExams.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={scoreMode === 'MANUAL' ? 'primary' : 'secondary'}
                    onClick={() => setScoreMode('MANUAL')}
                  >
                    Informar nota manualmente
                  </Button>
                </div>

                {scoreMode === 'EXAM' && userExams.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="sim-source-exam"
                        className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Avaliação da plataforma
                      </label>
                      <select
                        id="sim-source-exam"
                        value={sourceExamId}
                        onChange={(e) => setSourceExamId(e.target.value)}
                        className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                      >
                        {userExams.map((ex) => (
                          <option key={ex.examId} value={ex.examId}>
                            {ex.name} · {formatScoreValue(ex.netScore)} /{' '}
                            {formatScoreValue(ex.maxPossibleScore)} pts ({ex.takenAt})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="sim-score-scope-exam"
                        className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Escopo da pontuação
                      </label>
                      <select
                        id="sim-score-scope-exam"
                        value={scoreScope}
                        onChange={(e) => setScoreScope(e.target.value as ScoreScope)}
                        className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                      >
                        {SCORE_SCOPES.map((s) => (
                          <option key={s} value={s}>
                            {SCORE_SCOPE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="sim-manual-score"
                        className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Pontuação obtida *
                      </label>
                      <Input
                        id="sim-manual-score"
                        type="text"
                        inputMode="decimal"
                        placeholder="Ex.: 82.5"
                        value={manualScore}
                        onChange={(e) => setManualScore(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sim-manual-max"
                        className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Pontuação máxima
                      </label>
                      <Input
                        id="sim-manual-max"
                        type="text"
                        inputMode="decimal"
                        placeholder="Ex.: 120"
                        value={manualMaxScore}
                        onChange={(e) => setManualMaxScore(e.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sim-score-scope-manual"
                        className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Escopo da pontuação
                      </label>
                      <select
                        id="sim-score-scope-manual"
                        value={scoreScope}
                        onChange={(e) => setScoreScope(e.target.value as ScoreScope)}
                        className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                      >
                        {SCORE_SCOPES.map((s) => (
                          <option key={s} value={s}>
                            {SCORE_SCOPE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {contests.length === 0 ? (
                  <Alert variant="warning" className="text-xs">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span>
                        Sua base histórica ainda não possui concursos cadastrados. Importe um JSON
                        verificado na aba <strong>Base Histórica</strong> para comparar notas reais.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setActiveTab('database')}
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        Ir para Importação Histórica
                      </Button>
                    </div>
                  </Alert>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      <div className="sm:col-span-2 lg:col-span-1">
                        <label
                          htmlFor="sim-contest-search"
                          className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Buscar concurso
                        </label>
                        <Input
                          id="sim-contest-search"
                          placeholder="Órgão, sigla ou banca..."
                          value={contestSearch}
                          onChange={(e) => setContestSearch(e.target.value)}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="sim-contest"
                          className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Concurso histórico
                        </label>
                        <select
                          id="sim-contest"
                          value={selectedContestId}
                          onChange={(e) => handleSelectContest(e.target.value)}
                          className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        >
                          <option value="">Todos os concursos</option>
                          {filteredContests.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.examYear})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="sim-role"
                          className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Cargo / Especialidade
                        </label>
                        <select
                          id="sim-role"
                          value={selectedRoleId}
                          onChange={(e) => setSelectedRoleId(e.target.value)}
                          className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        >
                          <option value="">Todos os cargos</option>
                          {activeContest?.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                              {r.specialty ? ` — ${r.specialty}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="sim-locality"
                          className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Localidade / Lotação
                        </label>
                        <select
                          id="sim-locality"
                          value={selectedLocalityId}
                          onChange={(e) => setSelectedLocalityId(e.target.value)}
                          className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        >
                          <option value="">Todas as localidades</option>
                          {activeContest?.localities.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                              {l.stateCode ? ` (${l.stateCode})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="sim-modality"
                          className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Modalidade (não salva)
                        </label>
                        <select
                          id="sim-modality"
                          value={selectedModalityId}
                          onChange={(e) => setSelectedModalityId(e.target.value)}
                          className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        >
                          <option value="">Todas as listas</option>
                          {activeContest?.modalities.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.code} — {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button type="submit" disabled={isSimulating}>
                        {isSimulating ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Scale className="h-4 w-4" aria-hidden="true" />
                        )}
                        Executar Simulação Histórica
                      </Button>
                    </div>
                  </>
                )}
              </form>
            </CardContent>
          </Card>

          {simResult ? (
            <div className="space-y-6">
              {simResult.autoMatchWarning ? (
                <Alert variant="warning" className="text-xs">
                  {simResult.autoMatchWarning}
                </Alert>
              ) : null}

              {/* Resumo da entrada e nivel de correspondencia */}
              <Card>
                <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={MATCH_LEVEL_META[simResult.overallMatchLevel].variant}>
                        {MATCH_LEVEL_META[simResult.overallMatchLevel].label}
                      </Badge>
                      <Badge variant="neutral">
                        {SCORE_SCOPE_LABELS[simResult.inputSummary.scoreScope]}
                      </Badge>
                    </div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {simResult.inputSummary.scoreSource === 'USER_EXAM'
                        ? `Origem: ${simResult.inputSummary.sourceExamName}`
                        : 'Origem: Pontuação informada manualmente'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {simResult.privacyNotice}
                    </p>
                  </div>

                  <div className="shrink-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-4 py-2.5 text-right tabular-nums">
                    <span className="text-[11px] text-[var(--text-secondary)]">Nota analisada</span>
                    <p className="text-lg font-bold text-[var(--text-primary)]">
                      {formatScoreValue(simResult.inputSummary.scoreValue)}
                      {simResult.inputSummary.maxScore !== null
                        ? ` / ${formatScoreValue(simResult.inputSummary.maxScore)}`
                        : ''}{' '}
                      pts
                    </p>
                  </div>
                </CardContent>
              </Card>

              {/* Nivel 1: Comparacao com referencias historicas */}
              <Card>
                <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                  <CardTitle className="text-base">
                    Nível 1 — Comparação com Notas Históricas ({simResult.comparisons.length})
                  </CardTitle>
                  {simResult.supersededCountInScope > 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {simResult.supersededCountInScope} observação(ões) anterior(es) retificada(s)
                      e preservada(s) como histórico supersedido.
                    </p>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3 pt-4">
                  {simResult.comparisons.length === 0 ? (
                    <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
                      Nenhuma observação histórica localizada para o filtro selecionado.
                    </p>
                  ) : (
                    simResult.comparisons.map((comp) => {
                      const o = comp.observation;
                      const matchMeta = MATCH_LEVEL_META[comp.matchLevel];
                      const verMeta = VERIFICATION_STATUS_META[o.verificationStatus];
                      return (
                        <div
                          key={o.id}
                          className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs"
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="info">
                                  {OBSERVATION_TYPE_LABELS[o.observationType]}
                                </Badge>
                                <Badge variant={matchMeta.variant}>{matchMeta.label}</Badge>
                                <Badge variant={verMeta.variant}>{verMeta.label}</Badge>
                              </div>
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {o.contestName} ({o.examYear}) — {o.roleName}
                              </p>
                              <p className="text-[var(--text-secondary)]">
                                Localidade/Lotação: <strong>{o.localityName}</strong> · Lista:{' '}
                                <strong>
                                  {o.modalityCode} ({o.modalityName})
                                </strong>
                                {o.board ? ` · Banca: ${o.board}` : ''}
                              </p>
                            </div>

                            <div className="shrink-0 text-left tabular-nums sm:text-right">
                              <p className="text-base font-bold text-[var(--text-primary)]">
                                {formatScoreValue(o.scoreValue)}
                                {o.maxScore !== null
                                  ? ` / ${formatScoreValue(o.maxScore)}`
                                  : ''}{' '}
                                pts
                              </p>
                              {comp.pointDifference !== null ? (
                                <p className="text-xs font-semibold text-[var(--text-secondary)]">
                                  Diferença: {comp.pointDifference > 0 ? '+' : ''}
                                  {formatScoreValue(comp.pointDifference)} pts
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                            {comp.objectiveInterpretation}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
                            <span>Etapa: {o.stageName}</span>
                            {o.rankPosition !== null ? (
                              <span>Posição: {o.rankPosition}ª</span>
                            ) : null}
                            {o.publishedAt ? (
                              <span>Publicação: {formatIsoDatePtBr(o.publishedAt)}</span>
                            ) : null}
                            {o.sourceTitle ? (
                              <span className="inline-flex items-center gap-1">
                                Fonte: {o.sourceTitle}
                                {o.sourceUrl ? (
                                  <a
                                    href={o.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 text-[var(--brand-primary)] hover:underline"
                                  >
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                    abrir
                                  </a>
                                ) : null}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              {/* Serie entre edicoes/anos */}
              {simResult.editionSeries.length > 1 ? (
                <Card>
                  <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                    <CardTitle className="text-base">Comparação entre Edições / Anos</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Ano</th>
                            <th className="px-3 py-2 font-semibold">Concurso</th>
                            <th className="px-3 py-2 font-semibold">Tipo</th>
                            <th className="px-3 py-2 text-right font-semibold">Referência</th>
                            <th className="px-3 py-2 text-right font-semibold">Diferença</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {simResult.editionSeries.map((item, idx) => (
                            <tr key={`${item.contestId}-${idx}`}>
                              <td className="px-3 py-2 tabular-nums">{item.examYear}</td>
                              <td className="px-3 py-2 font-medium">{item.contestName}</td>
                              <td className="px-3 py-2">
                                {OBSERVATION_TYPE_LABELS[
                                  item.observationType as keyof typeof OBSERVATION_TYPE_LABELS
                                ] ?? item.observationType}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                {formatScoreValue(item.scoreValue)}
                                {item.maxScore !== null
                                  ? ` / ${formatScoreValue(item.maxScore)}`
                                  : ''}{' '}
                                pts
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {item.pointDifference !== null
                                  ? `${item.pointDifference > 0 ? '+' : ''}${formatScoreValue(item.pointDifference)} pts`
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {/* Comparacao por localidade / lotacao */}
              {simResult.localityComparison.length > 0 ? (
                <Card>
                  <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                      <CardTitle className="text-base">
                        Comparação por Localidade / Lotação ({simResult.localityComparison.length})
                      </CardTitle>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Localidades de concorrência/lotação são mantidas separadas das cidades de
                      aplicação da prova.
                    </p>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                    {simResult.localityComparison.map((loc) => (
                      <div
                        key={loc.localityId}
                        className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs"
                      >
                        <p className="font-semibold text-[var(--text-primary)]">
                          {loc.localityName}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Lista: {loc.modalityName} · Vagas imediatas:{' '}
                          {loc.immediateVacancies ?? '—'} · CR: {loc.reserveListLimit ?? '—'}
                        </p>
                        <p className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                          {loc.referenceScore !== null
                            ? `${formatScoreValue(loc.referenceScore)} pts`
                            : (AVAILABILITY_LABELS[
                                loc.dataAvailabilityStatus as keyof typeof AVAILABILITY_LABELS
                              ] ?? 'Sem dado')}
                        </p>
                        {loc.pointDifference !== null ? (
                          <p className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                            Diferença: {loc.pointDifference > 0 ? '+' : ''}
                            {formatScoreValue(loc.pointDifference)} pts
                          </p>
                        ) : null}
                        {loc.applicationCitiesNote ? (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Aplicação da prova: {loc.applicationCitiesNote}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : null}

              {/* Nivel 2: Estimativa de faixa de classificacao */}
              <Card>
                <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                  <CardTitle className="text-base">
                    Nível 2 — Estimativa de Classificação (Distribuição Anonimizada)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 pt-4 text-xs">
                  <Badge variant={simResult.rankEstimation.available ? 'info' : 'neutral'}>
                    {simResult.rankEstimation.available
                      ? `Faixa calculada (${simResult.rankEstimation.sampleSize} pontos anonimizados)`
                      : 'Distribuição insuficiente'}
                  </Badge>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {simResult.rankEstimation.message}
                  </p>
                  <p className="text-[var(--text-muted)]">{simResult.rankEstimation.disclaimer}</p>
                </CardContent>
              </Card>

              {/* Nivel 3: Cenarios historicos de convocacao */}
              <Card>
                <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <History className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                    <CardTitle className="text-base">
                      Nível 3 — Cenários Históricos de Convocação
                    </CardTitle>
                    <Badge
                      variant={
                        SUMMONS_SCENARIO_META[simResult.summonsScenario.scenarioCode]?.variant ??
                        'neutral'
                      }
                    >
                      {SUMMONS_SCENARIO_META[simResult.summonsScenario.scenarioCode]?.label ??
                        simResult.summonsScenario.scenarioCode}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 pt-4 text-xs">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {simResult.summonsScenario.message}
                  </p>

                  <div className="grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
                    <div className="rounded bg-[var(--bg-surface-subtle)] p-2.5">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Vagas imediatas
                      </span>
                      <p className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                        {simResult.summonsScenario.immediateVacancies ?? '—'}
                      </p>
                    </div>
                    <div className="rounded bg-[var(--bg-surface-subtle)] p-2.5">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Último convocado
                      </span>
                      <p className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                        {simResult.summonsScenario.lastSummonedPosition !== null
                          ? `${simResult.summonsScenario.lastSummonedPosition}ª`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded bg-[var(--bg-surface-subtle)] p-2.5">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Último nomeado
                      </span>
                      <p className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                        {simResult.summonsScenario.lastAppointedPosition !== null
                          ? `${simResult.summonsScenario.lastAppointedPosition}ª`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded bg-[var(--bg-surface-subtle)] p-2.5">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Último empossado
                      </span>
                      <p className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                        {simResult.summonsScenario.lastSwornInPosition !== null
                          ? `${simResult.summonsScenario.lastSwornInPosition}ª`
                          : '—'}
                      </p>
                    </div>
                  </div>

                  {simResult.summonsScenario.events.length > 0 ? (
                    <ol className="space-y-2 border-l-2 border-[var(--border-subtle)] pl-4">
                      {simResult.summonsScenario.events.map((ev) => (
                        <li key={ev.id} className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {formatIsoDatePtBr(ev.eventDate)} — {ev.label}
                            </span>
                            <Badge variant="neutral">
                              {SUMMONS_EVENT_LABELS[ev.eventType] ?? ev.eventType}
                            </Badge>
                          </div>
                          <p className="text-[var(--text-secondary)] tabular-nums">
                            {ev.reachedRankPosition !== null
                              ? `Posição alcançada: ${ev.reachedRankPosition}ª`
                              : 'Posição não informada'}
                            {ev.reachedScore !== null
                              ? ` · Nota: ${formatScoreValue(ev.reachedScore)} pts`
                              : ''}
                            {ev.summonedCount !== null ? ` · Quantidade: ${ev.summonedCount}` : ''}
                          </p>
                          {ev.alternationNote ? (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Alternância: {ev.alternationNote}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  ) : null}

                  <Alert variant="warning" className="text-xs">
                    <div className="flex items-start gap-2">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <ul className="list-disc space-y-0.5 pl-4">
                        {simResult.summonsScenario.limitations.map((lim) => (
                          <li key={lim}>{lim}</li>
                        ))}
                      </ul>
                    </div>
                  </Alert>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      ) : (
        /* Aba Base Historica & Importacao JSON versionada */
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">
                  Prompt Mestre para Pesquisa Histórica (IA Externa)
                </CardTitle>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Prioriza fontes oficiais (bancas, órgãos, diários oficiais), bloqueia PII e gera
                  JSON no contrato <code>v{HISTORICAL_CONTEST_SCHEMA_VERSION}</code>.
                </p>
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={handleCopyMasterPrompt}>
                {promptCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiado!
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiar Prompt Mestre
                  </>
                )}
              </Button>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
              <CardTitle className="text-base">
                Importar Dados Históricos de Concurso (JSON)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              {importError ? (
                <Alert variant="error" className="text-xs">
                  {importError}
                </Alert>
              ) : null}
              {importSuccess ? (
                <Alert variant="success" className="text-xs">
                  {importSuccess}
                </Alert>
              ) : null}

              <div>
                <label
                  htmlFor="historical-json-input"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Cole o JSON gerado conforme o contrato{' '}
                  <code>historical_contest_data_schema_version: &quot;1.0&quot;</code>
                </label>
                <textarea
                  id="historical-json-input"
                  rows={8}
                  value={rawJson}
                  onChange={(e) => setRawJson(e.target.value)}
                  placeholder='{ "historical_contest_data_schema_version": "1.0", ... }'
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={handlePreviewImport}
                  disabled={isPreviewing || rawJson.trim().length === 0}
                >
                  {isPreviewing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4" aria-hidden="true" />
                  )}
                  Validar e Pré-visualizar
                </Button>
              </div>

              {preview ? (
                <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Prévia da Importação Histórica
                    </span>
                    <Badge variant={preview.canCommit ? 'correct' : 'incorrect'}>
                      {preview.canCommit
                        ? 'Pronto para confirmar'
                        : 'Erros bloqueantes encontrados'}
                    </Badge>
                  </div>

                  {preview.contestPreview ? (
                    <p className="text-[var(--text-secondary)]">
                      <strong>{preview.contestPreview.name}</strong> ·{' '}
                      {preview.contestPreview.institution} ({preview.contestPreview.examYear}) ·{' '}
                      {preview.summary.cutoffObservationsCount} observação(ões),{' '}
                      {preview.summary.summonsEventsCount} evento(s),{' '}
                      {preview.summary.scoreDistributionPointsCount} ponto(s) anonimizados.
                    </p>
                  ) : null}

                  {preview.duplicateBatchFound ? (
                    <Alert variant="warning" className="text-xs">
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          checked={overrideDuplicateHash}
                          onChange={(e) => setOverrideDuplicateHash(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          Este JSON idêntico já foi importado anteriormente. Confirme aqui apenas se
                          desejar gravar novamente.
                        </span>
                      </label>
                    </Alert>
                  ) : null}

                  {preview.matchingExistingContest && preview.canCommit ? (
                    <div className="rounded bg-[var(--bg-surface)] p-2.5">
                      <label
                        htmlFor="sim-target-contest"
                        className="mb-1 block font-medium text-[var(--text-primary)]"
                      >
                        Concurso existente semelhante detectado:
                      </label>
                      <select
                        id="sim-target-contest"
                        value={targetContestIdForCommit}
                        onChange={(e) => setTargetContestIdForCommit(e.target.value)}
                        className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs"
                      >
                        <option value={preview.matchingExistingContest.id}>
                          Atualizar / retificar concurso existente:{' '}
                          {preview.matchingExistingContest.name}
                        </option>
                        <option value="">Criar como novo registro de concurso separado</option>
                      </select>
                    </div>
                  ) : null}

                  {preview.issues.length > 0 ? (
                    <ul className="space-y-1">
                      {preview.issues.map((issue, idx) => (
                        <li
                          key={`${issue.code}-${idx}`}
                          className="flex items-start gap-1.5 text-xs"
                        >
                          {issue.severity === 'ERROR' ? (
                            <AlertTriangle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-incorrect-fg)]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Info
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-pending-fg)]"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            <strong>{issue.path || 'documento'}:</strong> {issue.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {preview.canCommit ? (
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setPreview(null)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleCommitImport}
                        disabled={
                          isCommitting ||
                          (Boolean(preview.duplicateBatchFound) && !overrideDuplicateHash)
                        }
                      >
                        {isCommitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Confirmar Importação Histórica
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
              <CardTitle className="text-base">
                Concursos na Base Histórica ({contests.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {contests.length === 0 ? (
                <p className="py-6 text-center text-[var(--text-secondary)]">
                  Nenhum concurso histórico cadastrado ainda.
                </p>
              ) : (
                contests.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                  >
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {c.name} ({c.examYear})
                    </p>
                    <p className="mt-0.5 text-[var(--text-secondary)]">
                      {c.institution}
                      {c.board ? ` · Banca: ${c.board}` : ''} · {c.roles.length} cargo(s) ·{' '}
                      {c.localities.length} localidade(s) · {c.modalities.length} modalidade(s)
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                      Observações vigentes: {c.counts.observations} · Supersedidas:{' '}
                      {c.counts.supersededObservations} · Eventos de convocação:{' '}
                      {c.counts.summonsEvents} · Pontos anonimizados: {c.counts.distributionPoints}{' '}
                      · Fontes: {c.counts.sources}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {importHistory.length > 0 ? (
            <Card>
              <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                <CardTitle className="text-sm">Histórico de Atualizações (Lotes)</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-subtle)] pt-2 text-xs">
                {importHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {typeof h.summary?.contestName === 'string'
                          ? h.summary.contestName
                          : `Lote v${h.schemaVersion}`}
                      </span>{' '}
                      <Badge variant={h.status === 'COMMITTED' ? 'correct' : 'neutral'}>
                        {h.status}
                      </Badge>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatIsoDatePtBr(h.committedAt ?? h.createdAt)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
