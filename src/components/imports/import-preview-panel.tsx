'use client';

import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderTree,
  Info,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { CategoryResolutionItem } from '@/modules/imports/contract';
import type { ImportPreviewResult } from '@/modules/imports/service';
import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';

interface ImportPreviewPanelProps {
  preview: ImportPreviewResult;
  taxonomyTree: SubjectTreeDto[];
  resolutions: Record<string, CategoryResolutionItem>;
  onChangeResolution: (pathKey: string, resolution: CategoryResolutionItem) => void;
  overrideDuplicateHash: boolean;
  onChangeOverrideDuplicate: (checked: boolean) => void;
  examTitleOverride: string;
  onChangeExamTitleOverride: (value: string) => void;
  isCommitting: boolean;
  isCancelling: boolean;
  commitError: string | null;
  onConfirmCommit: () => Promise<void>;
  onCancelBatch: () => Promise<void>;
  onBackToEdit: () => void;
}

const QUESTIONS_PER_PAGE = 10;

function flattenTaxonomyOptions(
  tree: SubjectTreeDto[],
): Array<{ key: string; subjectId: string; topicNodeId: string | null; label: string }> {
  const options: Array<{
    key: string;
    subjectId: string;
    topicNodeId: string | null;
    label: string;
  }> = [];

  function walk(subjectId: string, prefix: string, nodes: TopicNodeTreeDto[]) {
    for (const node of nodes) {
      if (!node.isActive) continue;
      const fullLabel = `${prefix} > ${node.name}`;
      options.push({
        key: `${subjectId}::${node.id}`,
        subjectId,
        topicNodeId: node.id,
        label: fullLabel,
      });
      walk(subjectId, fullLabel, node.children);
    }
  }

  for (const subject of tree) {
    if (!subject.isActive) continue;
    options.push({
      key: `${subject.id}::`,
      subjectId: subject.id,
      topicNodeId: null,
      label: `${subject.name} (Matéria raiz)`,
    });
    walk(subject.id, subject.name, subject.children);
  }

  return options;
}

export function ImportPreviewPanel({
  preview,
  taxonomyTree,
  resolutions,
  onChangeResolution,
  overrideDuplicateHash,
  onChangeOverrideDuplicate,
  examTitleOverride,
  onChangeExamTitleOverride,
  isCommitting,
  isCancelling,
  commitError,
  onConfirmCommit,
  onCancelBatch,
  onBackToEdit,
}: ImportPreviewPanelProps) {
  const [page, setPage] = React.useState(1);
  const [expandedQuestion, setExpandedQuestion] = React.useState<number | null>(null);

  const taxonomyOptions = React.useMemo(() => flattenTaxonomyOptions(taxonomyTree), [taxonomyTree]);

  const totalPages = Math.max(1, Math.ceil(preview.questions.length / QUESTIONS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleQuestions = preview.questions.slice(
    (safePage - 1) * QUESTIONS_PER_PAGE,
    safePage * QUESTIONS_PER_PAGE,
  );

  const unresolvedUnknownCount = preview.unknownCategories.filter(
    (group) => !resolutions[group.pathKey],
  ).length;

  const needsDuplicateAck =
    preview.duplicateNotice?.type === 'EXACT_HASH' && !overrideDuplicateHash;

  const canConfirm =
    Boolean(preview.previewBatchId) &&
    preview.blockingErrorCount === 0 &&
    unresolvedUnknownCount === 0 &&
    !needsDuplicateAck &&
    !isCommitting &&
    !isCancelling;

  return (
    <div className="space-y-6">
      {/* Cabecalho de Status da Validacao */}
      <Card>
        <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Pré-visualização da Importação</CardTitle>
              <Badge variant="neutral">Contrato v{preview.schemaVersion}</Badge>
              {preview.blockingErrorCount > 0 ? (
                <Badge variant="incorrect">
                  <XCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                  {preview.blockingErrorCount} erro(s) impeditivo(s)
                </Badge>
              ) : unresolvedUnknownCount > 0 ? (
                <Badge variant="pending">
                  <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                  Aguardando resolução de {unresolvedUnknownCount} categoria(s)
                </Badge>
              ) : (
                <Badge variant="correct">
                  <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                  Pronto para confirmar
                </Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Nenhum dado foi salvo na tabela de provas ainda. Revise o resumo abaixo antes de
              confirmar.
            </p>
          </div>

          <Button type="button" variant="outline" size="sm" onClick={onBackToEdit}>
            Voltar e corrigir JSON
          </Button>
        </CardHeader>

        <CardContent className="space-y-5 pt-5">
          {/* Metadados da Prova */}
          {preview.examPreview ? (
            <div className="grid grid-cols-1 gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4 md:grid-cols-2">
              <div className="space-y-1.5 md:col-span-2">
                <label
                  htmlFor="preview-exam-title"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Nome da prova (editável antes da confirmação)
                </label>
                <Input
                  id="preview-exam-title"
                  value={examTitleOverride}
                  onChange={(e) => onChangeExamTitleOverride(e.target.value)}
                  disabled={isCommitting}
                />
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 md:col-span-2">
                <div>
                  <dt className="text-[var(--text-secondary)]">Concurso</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {preview.examPreview.contest ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Banca / Órgão</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {[preview.examPreview.board, preview.examPreview.institution]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Data / Ano</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                    {preview.examPreview.takenAt}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Modalidade / Tipo</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {preview.examPreview.evaluationMode} · {preview.examPreview.originType}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {/* Contadores reais de validacao */}
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Questões válidas</dt>
              <dd className="mt-1 text-lg font-semibold text-[var(--status-correct-fg)] tabular-nums">
                {preview.summary.validQuestions} / {preview.summary.totalQuestions}
              </dd>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Com avisos / erros</dt>
              <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {preview.summary.warningQuestions} aviso(s) · {preview.summary.errorQuestions}{' '}
                erro(s)
              </dd>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Sem gabarito / Anuladas</dt>
              <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {preview.summary.missingOfficialAnswerCount} · {preview.summary.voidQuestionsCount}
              </dd>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Sem classif. / Desconhecidas</dt>
              <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {preview.summary.unclassifiedCount} ·{' '}
                {preview.summary.unknownCategoryQuestionsCount}
              </dd>
            </div>
          </dl>

          {/* Alerta de duplicidade */}
          {preview.duplicateNotice ? (
            <Alert variant="warning" role="alert" className="space-y-2.5">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold">Possível duplicidade detectada</p>
                  <p className="mt-0.5 text-xs">{preview.duplicateNotice.message}</p>
                </div>
              </div>
              {preview.duplicateNotice.type === 'EXACT_HASH' ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={overrideDuplicateHash}
                    onChange={(e) => onChangeOverrideDuplicate(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand-primary)]"
                  />
                  Confirmo que desejo importar uma nova cópia mesmo com o arquivo já importado
                  anteriormente.
                </label>
              ) : null}
            </Alert>
          ) : null}

          {/* Ocorrencias de validacao (erros e avisos) */}
          {preview.issues.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Relatório de Validação ({preview.issues.length} ocorrência(s))
              </h3>
              <ul className="scroll-stable m-0 max-h-64 space-y-2 overflow-y-auto p-0">
                {preview.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${issue.fieldPath}-${idx}`}
                    className="list-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {issue.severity === 'ERROR' ? (
                        <Badge variant="incorrect">
                          <AlertCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                          Erro
                        </Badge>
                      ) : issue.severity === 'WARNING' ? (
                        <Badge variant="pending">
                          <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                          Aviso
                        </Badge>
                      ) : (
                        <Badge variant="info">
                          <Info className="mr-1 h-3 w-3" aria-hidden="true" />
                          Info
                        </Badge>
                      )}
                      {issue.questionNumber ? (
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          Questão #{issue.questionNumber}
                        </span>
                      ) : null}
                      <code className="font-mono-code rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                        {issue.fieldPath}
                      </code>
                    </div>
                    <p className="mt-1.5 font-medium text-[var(--text-primary)]">{issue.message}</p>
                    <p className="mt-0.5 text-[var(--text-secondary)]">{issue.resolutionHint}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Resolucao explicita de classificacoes desconhecidas */}
      {preview.unknownCategories.length > 0 ? (
        <Card>
          <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              <CardTitle>
                Resolução de Classificações Desconhecidas ({preview.unknownCategories.length})
              </CardTitle>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Nenhuma categoria é criada automaticamente sem sua aprovação. Escolha o destino de
              cada caminho não encontrado na sua taxonomia.
            </p>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {preview.unknownCategories.map((group) => {
              const current = resolutions[group.pathKey];
              const mappedKey =
                current?.action === 'MAP_EXISTING'
                  ? `${current.subjectId}::${current.topicNodeId ?? ''}`
                  : '';

              return (
                <div
                  key={group.pathKey}
                  className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {group.displayPath}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Trecho não encontrado: <strong>{group.missingFromLevel}</strong> · Questões
                        afetadas:{' '}
                        <span className="tabular-nums">
                          {group.questionNumbers.map((n) => `#${n}`).join(', ')}
                        </span>
                      </p>
                    </div>
                    <Badge variant={current ? 'correct' : 'pending'}>
                      {current ? 'Resolvido' : 'Pendente'}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={current?.action === 'CREATE_CATEGORY' ? 'primary' : 'outline'}
                      onClick={() =>
                        onChangeResolution(group.pathKey, { action: 'CREATE_CATEGORY' })
                      }
                    >
                      Criar ramo na taxonomia
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={current?.action === 'LEAVE_UNCLASSIFIED' ? 'primary' : 'outline'}
                      onClick={() =>
                        onChangeResolution(group.pathKey, { action: 'LEAVE_UNCLASSIFIED' })
                      }
                    >
                      Deixar sem classificação
                    </Button>
                  </div>

                  {taxonomyOptions.length > 0 ? (
                    <div className="space-y-1">
                      <label
                        htmlFor={`map-cat-${group.pathKey}`}
                        className="block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Ou vincular a uma categoria existente da sua taxonomia:
                      </label>
                      <select
                        id={`map-cat-${group.pathKey}`}
                        value={mappedKey}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          const [subjectId, topicNodeId] = val.split('::');
                          if (subjectId) {
                            onChangeResolution(group.pathKey, {
                              action: 'MAP_EXISTING',
                              subjectId,
                              topicNodeId: topicNodeId || null,
                            });
                          }
                        }}
                        className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                      >
                        <option value="">Selecionar categoria existente...</option>
                        {taxonomyOptions.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {/* Lista Paginada de Questoes */}
      {preview.questions.length > 0 ? (
        <Card>
          <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Questões Analisadas ({preview.questions.length})</CardTitle>
            {totalPages > 1 ? (
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <span className="tabular-nums">
                  Página {safePage} de {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Próxima página"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </CardHeader>
          <CardContent className="divide-y divide-[var(--border-subtle)] pt-2">
            {visibleQuestions.map((q) => {
              const isExpanded = expandedQuestion === q.questionNumber;
              return (
                <div key={q.questionNumber} className="space-y-1.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        Questão #{q.questionNumber}
                      </span>
                      <Badge variant="neutral">{q.questionType}</Badge>
                      <Badge
                        variant={
                          q.officialAnswerStatus === 'VOID'
                            ? 'void'
                            : q.officialAnswerStatus === 'MISSING' ||
                                q.officialAnswerStatus === 'REVIEW_REQUIRED'
                              ? 'pending'
                              : 'info'
                        }
                      >
                        Gabarito:{' '}
                        {q.officialAnswerStatus === 'VOID'
                          ? 'Anulada'
                          : q.officialAnswerStatus === 'MISSING'
                            ? 'Ausente'
                            : (q.officialAnswerValue ?? 'Revisão')}
                      </Badge>
                      <Badge
                        variant={
                          q.validationStatus === 'ERROR'
                            ? 'incorrect'
                            : q.validationStatus === 'WARNING'
                              ? 'pending'
                              : 'correct'
                        }
                      >
                        {q.validationStatus === 'ERROR'
                          ? 'Erro'
                          : q.validationStatus === 'WARNING'
                            ? 'Aviso'
                            : 'Válida'}
                      </Badge>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedQuestion(isExpanded ? null : q.questionNumber)}
                      className="text-xs font-medium text-[var(--brand-primary)] hover:underline"
                    >
                      {isExpanded ? 'Recolher enunciado' : 'Ver enunciado'}
                    </button>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)]">
                    Classificação:{' '}
                    <span className="font-medium text-[var(--text-primary)]">
                      {q.category.status === 'MATCHED'
                        ? q.category.resolvedPathLabel
                        : q.category.status === 'UNKNOWN' && q.category.rawSubject
                          ? `${[q.category.rawSubject, ...q.category.rawTopicPath].join(' > ')} (pendente)`
                          : 'Sem classificação'}
                    </span>{' '}
                    · {q.optionsCount} alternativa(s)
                  </p>

                  <p
                    className={
                      isExpanded
                        ? 'rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs whitespace-pre-wrap text-[var(--text-primary)]'
                        : 'truncate text-xs text-[var(--text-secondary)]'
                    }
                  >
                    {q.statement}
                  </p>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {/* Barra de Confirmacao */}
      {commitError ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{commitError}</span>
        </Alert>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {preview.previewBatchId ? (
            <Button
              type="button"
              variant="outline"
              onClick={onCancelBatch}
              disabled={isCommitting || isCancelling}
            >
              {isCancelling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Cancelando...
                </>
              ) : (
                'Cancelar Importação'
              )}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={onBackToEdit}
            disabled={isCommitting || isCancelling}
          >
            Voltar
          </Button>
        </div>

        <Button
          type="button"
          onClick={onConfirmCommit}
          disabled={!canConfirm}
          className="w-full sm:w-auto"
        >
          {isCommitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Confirmando e gravando...
            </>
          ) : (
            'Confirmar Importação'
          )}
        </Button>
      </div>
    </div>
  );
}
