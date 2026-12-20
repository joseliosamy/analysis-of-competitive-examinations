'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPaste,
  FileJson,
  History,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  type CategoryResolutionItem,
  IMPORT_SCHEMA_VERSION,
  MASTER_PROMPT_VERSION,
  MAX_IMPORT_PAYLOAD_BYTES,
  MAX_QUESTIONS_PER_BATCH,
} from '@/modules/imports/contract';
import type {
  ImportCommitResult,
  ImportHistoryItem,
  ImportPreviewResult,
} from '@/modules/imports/service';
import type { SubjectTreeDto } from '@/modules/taxonomy/normalize';
import { ImportHistoryPanel } from './import-history-panel';
import { ImportPreviewPanel } from './import-preview-panel';
import { MasterPromptPanel } from './master-prompt-panel';

interface ImportWorkspaceProps {
  initialTaxonomyTree: SubjectTreeDto[];
  initialHistory: ImportHistoryItem[];
  masterPromptText: string;
}

type WorkspaceTab = 'import' | 'prompt' | 'history';
type InputMode = 'paste' | 'file';

export function ImportWorkspace({
  initialTaxonomyTree,
  initialHistory,
  masterPromptText,
}: ImportWorkspaceProps) {
  const [activeTab, setActiveTab] = React.useState<WorkspaceTab>('import');
  const [inputMode, setInputMode] = React.useState<InputMode>('paste');
  const [taxonomyTree, setTaxonomyTree] = React.useState<SubjectTreeDto[]>(initialTaxonomyTree);
  const [history, setHistory] = React.useState<ImportHistoryItem[]>(initialHistory);

  // Estado da entrada (arquivo ou colagem)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [fileValidationError, setFileValidationError] = React.useState<string | null>(null);
  const [rawJsonText, setRawJsonText] = React.useState('');

  // Estado do fluxo de validacao / previa / confirmacao
  const [isValidating, setIsValidating] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<ImportPreviewResult | null>(null);
  const [resolutions, setResolutions] = React.useState<Record<string, CategoryResolutionItem>>({});
  const [overrideDuplicateHash, setOverrideDuplicateHash] = React.useState(false);
  const [examTitleOverride, setExamTitleOverride] = React.useState('');

  const [isCommitting, setIsCommitting] = React.useState(false);
  const [isCancelling, setIsCancelling] = React.useState(false);
  const [commitError, setCommitError] = React.useState<string | null>(null);
  const [commitResult, setCommitResult] = React.useState<ImportCommitResult | null>(null);
  const [statusBanner, setStatusBanner] = React.useState<{
    variant: 'success' | 'info' | 'warning';
    message: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const activeSubjectsCount = taxonomyTree.filter((s) => s.isActive).length;

  const currentStep = commitResult
    ? 6
    : isCommitting
      ? 5
      : preview
        ? 4
        : isValidating
          ? 3
          : activeTab === 'prompt'
            ? 1
            : 2;

  async function refreshHistoryAndTaxonomy() {
    try {
      const [histRes, taxRes] = await Promise.all([
        fetch('/api/imports/history?limit=25', { cache: 'no-store' }),
        fetch('/api/taxonomy/tree?includeInactive=false', { cache: 'no-store' }),
      ]);
      const histPayload = (await histRes.json()) as {
        ok: boolean;
        data?: { history: ImportHistoryItem[] };
      };
      if (histRes.ok && histPayload.ok && histPayload.data) {
        setHistory(histPayload.data.history);
      }
      const taxPayload = (await taxRes.json()) as {
        ok: boolean;
        data?: { tree: SubjectTreeDto[] };
      };
      if (taxRes.ok && taxPayload.ok && taxPayload.data) {
        setTaxonomyTree(taxPayload.data.tree);
      }
    } catch {
      // Silencioso em refresh auxiliar
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setFileValidationError(null);
    setPreviewError(null);
    setStatusBanner(null);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.json')) {
      setSelectedFile(null);
      setFileValidationError('Arquivo inválido: selecione um arquivo com extensão .json.');
      return;
    }

    if (file.size === 0) {
      setSelectedFile(null);
      setFileValidationError('Arquivo inválido: o arquivo selecionado está vazio.');
      return;
    }

    if (file.size > MAX_IMPORT_PAYLOAD_BYTES) {
      setSelectedFile(null);
      setFileValidationError('Arquivo inválido: excede o limite máximo de 2 MB.');
      return;
    }

    setSelectedFile(file);
  }

  async function handleValidateAndPreview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreviewError(null);
    setCommitError(null);
    setCommitResult(null);
    setStatusBanner(null);

    if (inputMode === 'file') {
      if (!selectedFile) {
        setFileValidationError('Selecione um arquivo .json antes de validar.');
        return;
      }
    } else if (!rawJsonText.trim()) {
      setPreviewError('Cole o conteúdo JSON gerado pela IA antes de validar.');
      return;
    }

    setIsValidating(true);
    try {
      let response: Response;
      if (inputMode === 'file' && selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        response = await fetch('/api/imports/preview', {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch('/api/imports/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rawJson: rawJsonText }),
        });
      }

      const payload = (await response.json()) as {
        ok: boolean;
        data?: { preview: ImportPreviewResult };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setPreviewError(payload.error?.message ?? 'Não foi possível validar o conteúdo enviado.');
        return;
      }

      const nextPreview = payload.data.preview;
      setPreview(nextPreview);
      setResolutions({});
      setOverrideDuplicateHash(false);
      setExamTitleOverride(nextPreview.examPreview?.title ?? '');
      await refreshHistoryAndTaxonomy();
    } catch {
      setPreviewError('Erro de comunicação ao validar o JSON.');
    } finally {
      setIsValidating(false);
    }
  }

  async function handleConfirmCommit() {
    if (!preview?.previewBatchId) return;
    setCommitError(null);
    setIsCommitting(true);

    try {
      const response = await fetch('/api/imports/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previewBatchId: preview.previewBatchId,
          categoryResolutions: resolutions,
          allowWarnings: true,
          overrideDuplicateHash,
          examOverrides:
            examTitleOverride.trim() && examTitleOverride.trim() !== preview.examPreview?.title
              ? { title: examTitleOverride.trim() }
              : undefined,
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        data?: { result: ImportCommitResult };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setCommitError(payload.error?.message ?? 'Falha ao confirmar a importação.');
        return;
      }

      setCommitResult(payload.data.result);
      setPreview(null);
      setSelectedFile(null);
      setRawJsonText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshHistoryAndTaxonomy();
    } catch {
      setCommitError('Erro de conexão ao gravar a importação.');
    } finally {
      setIsCommitting(false);
    }
  }

  async function handleCancelBatch() {
    if (!preview?.previewBatchId) {
      setPreview(null);
      return;
    }
    setIsCancelling(true);
    setCommitError(null);
    try {
      const res = await fetch(`/api/imports/${preview.previewBatchId}/cancel`, {
        method: 'POST',
      });
      if (res.ok) {
        setPreview(null);
        setStatusBanner({
          variant: 'info',
          message: 'Importação cancelada. Nenhum dado de prova ou questão foi gravado.',
        });
        await refreshHistoryAndTaxonomy();
      } else {
        setCommitError('Não foi possível cancelar a pré-visualização.');
      }
    } catch {
      setCommitError('Erro de conexão ao cancelar a pré-visualização.');
    } finally {
      setIsCancelling(false);
    }
  }

  function handleUseExampleJson(jsonText: string, exampleTitle: string) {
    setActiveTab('import');
    setInputMode('paste');
    setPreview(null);
    setCommitResult(null);
    setPreviewError(null);
    setRawJsonText(jsonText);
    setStatusBanner({
      variant: 'info',
      message: `Exemplo "${exampleTitle}" carregado no campo de colagem. Clique em "Validar e Pré-visualizar".`,
    });
  }

  const steps = [
    { num: 1, label: 'Preparação' },
    { num: 2, label: 'Envio' },
    { num: 3, label: 'Validação' },
    { num: 4, label: 'Revisão' },
    { num: 5, label: 'Confirmação' },
    { num: 6, label: 'Resultado' },
  ];

  return (
    <div className="space-y-6">
      {/* Cabecalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Importação de Provas (JSON)
            </h1>
            <Badge variant="info">Contrato v{IMPORT_SCHEMA_VERSION}</Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Estruture provas usando o Prompt Mestre em uma IA externa, valide em 9 camadas, resolva
            classificações na pré-visualização e grave de forma transacional.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => setActiveTab(activeTab === 'prompt' ? 'import' : 'prompt')}
          className="w-full shrink-0 whitespace-nowrap sm:w-auto"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {activeTab === 'prompt'
            ? 'Voltar ao Importador'
            : `Prompt Mestre v${MASTER_PROMPT_VERSION}`}
        </Button>
      </div>

      {/* Stepper de 6 etapas */}
      <ol
        aria-label="Etapas da importação"
        className="grid grid-cols-3 gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:grid-cols-6"
      >
        {steps.map((step) => {
          const isCurrent = step.num === currentStep;
          const isCompleted = step.num < currentStep;
          return (
            <li
              key={step.num}
              className={`flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs ${
                isCurrent
                  ? 'bg-[var(--brand-primary)] font-semibold text-white'
                  : isCompleted
                    ? 'bg-[var(--status-correct-bg)] font-medium text-[var(--status-correct-fg)]'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              <span className="tabular-nums">{step.num}.</span>
              <span className="truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>

      {/* Abas principais */}
      <div
        role="tablist"
        aria-label="Seções de importação"
        className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'import'}
          variant={activeTab === 'import' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('import')}
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Importar Prova
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'prompt'}
          variant={activeTab === 'prompt' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('prompt')}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Prompt Mestre & Exemplos
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          variant={activeTab === 'history' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('history')}
        >
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          Histórico ({history.length})
        </Button>
      </div>

      {statusBanner ? (
        <Alert variant={statusBanner.variant} role="status">
          {statusBanner.message}
        </Alert>
      ) : null}

      {/* Conteudo da Aba Ativa */}
      {activeTab === 'prompt' ? (
        <MasterPromptPanel
          promptText={masterPromptText}
          activeSubjectsCount={activeSubjectsCount}
          onUseExampleJson={handleUseExampleJson}
        />
      ) : activeTab === 'history' ? (
        <ImportHistoryPanel history={history} onRefresh={refreshHistoryAndTaxonomy} />
      ) : commitResult ? (
        /* Etapa 6: Comprovante de Importacao Concluida */
        <Card>
          <CardHeader className="border-b border-[var(--border-subtle)] pb-4">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-5 w-5 text-[var(--status-correct-fg)]"
                aria-hidden="true"
              />
              <CardTitle>Importação Concluída com Sucesso</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 pt-5">
            <p className="text-sm text-[var(--text-secondary)]">
              A prova{' '}
              <strong className="text-[var(--text-primary)]">{commitResult.examName}</strong> foi
              persistida de forma atômica no banco de dados. Você já pode registrar suas respostas e
              calcular o desempenho oficial.
            </p>

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Questões importadas</dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {commitResult.importedQuestionsCount}
                </dd>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Classificadas</dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--status-correct-fg)] tabular-nums">
                  {commitResult.classifiedQuestionsCount}
                </dd>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Sem classificação</dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {commitResult.unclassifiedQuestionsCount}
                </dd>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Categorias criadas</dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {commitResult.createdCategoriesCount}
                </dd>
              </div>
            </dl>

            <p className="font-mono-code text-xs text-[var(--text-muted)]">
              Lote: {commitResult.batchId} · Prova: {commitResult.examId}
            </p>

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/exams/${commitResult.examId}`}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Abrir Prova e Registrar Respostas
              </Link>
              <Button type="button" variant="outline" onClick={() => setCommitResult(null)}>
                Nova Importação
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCommitResult(null);
                  setActiveTab('history');
                }}
              >
                Ver no Histórico
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : preview ? (
        /* Etapa 4 & 5: Pre-visualizacao, Resolucao e Confirmacao */
        <ImportPreviewPanel
          preview={preview}
          taxonomyTree={taxonomyTree}
          resolutions={resolutions}
          onChangeResolution={(pathKey, resolution) =>
            setResolutions((prev) => ({ ...prev, [pathKey]: resolution }))
          }
          overrideDuplicateHash={overrideDuplicateHash}
          onChangeOverrideDuplicate={setOverrideDuplicateHash}
          examTitleOverride={examTitleOverride}
          onChangeExamTitleOverride={setExamTitleOverride}
          isCommitting={isCommitting}
          isCancelling={isCancelling}
          commitError={commitError}
          onConfirmCommit={handleConfirmCommit}
          onCancelBatch={handleCancelBatch}
          onBackToEdit={() => {
            setPreview(null);
            setCommitError(null);
          }}
        />
      ) : (
        /* Etapa 2: Formulario de Envio (Arquivo .json ou Colagem Direta) */
        <Card>
          <CardHeader className="border-b border-[var(--border-subtle)] pb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Enviar JSON da Prova</CardTitle>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Formato aceito: JSON (contrato v{IMPORT_SCHEMA_VERSION}) · Limite: 2 MB e até{' '}
                  {MAX_QUESTIONS_PER_BATCH} questões por lote.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={inputMode === 'paste' ? 'primary' : 'outline'}
                  onClick={() => {
                    setInputMode('paste');
                    setFileValidationError(null);
                  }}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                  Colar JSON
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={inputMode === 'file' ? 'primary' : 'outline'}
                  onClick={() => {
                    setInputMode('file');
                    setPreviewError(null);
                  }}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Enviar Arquivo (.json)
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-5">
            <form onSubmit={handleValidateAndPreview} className="space-y-4">
              {previewError ? (
                <Alert variant="error" role="alert" className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{previewError}</span>
                </Alert>
              ) : null}

              {fileValidationError ? (
                <Alert variant="error" role="alert" className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{fileValidationError}</span>
                </Alert>
              ) : null}

              {inputMode === 'file' ? (
                <div className="space-y-3 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-6 text-center">
                  <FileJson
                    className="mx-auto h-9 w-9 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <div>
                    <label
                      htmlFor="import-json-file"
                      className="block text-sm font-medium text-[var(--text-primary)]"
                    >
                      Selecione um arquivo .json (UTF-8, até 2 MB)
                    </label>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      {selectedFile
                        ? `Arquivo selecionado: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                        : 'Nenhum arquivo selecionado.'}
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    id="import-json-file"
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    disabled={isValidating}
                    className="mx-auto block max-w-full text-xs text-[var(--text-secondary)] file:mr-3 file:rounded-[var(--radius-sm)] file:border file:border-[var(--border-strong)] file:bg-[var(--bg-surface)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--text-primary)] hover:file:bg-[var(--bg-surface-subtle)]"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="import-json-paste"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Conteúdo JSON da prova
                  </label>
                  <textarea
                    id="import-json-paste"
                    rows={12}
                    value={rawJsonText}
                    onChange={(e) => setRawJsonText(e.target.value)}
                    disabled={isValidating}
                    placeholder={`{\n  "schema_version": "${IMPORT_SCHEMA_VERSION}",\n  "exam": { ... },\n  "questions": [ ... ]\n}`}
                    className="font-mono-code w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:opacity-50"
                  />
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-[var(--text-secondary)]">
                  Precisa do modelo? Acesse a aba{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('prompt')}
                    className="font-medium text-[var(--brand-primary)] hover:underline"
                  >
                    Prompt Mestre &amp; Exemplos
                  </button>
                  .
                </p>

                <Button type="submit" disabled={isValidating} className="w-full sm:w-auto">
                  {isValidating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Validando JSON...
                    </>
                  ) : (
                    'Validar e Pré-visualizar'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
