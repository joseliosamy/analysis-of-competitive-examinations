'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Grid,
  Loader2,
  Play,
  Sparkles,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import { parseAnswersText } from '@/modules/processing/answer-text-parser';
import type {
  AnswerInputMode,
  ExtractionDiagnosticsJson,
  StepKey,
  StepProgressJson,
} from '@/server/db/schema/processing';
import type {
  CanonicalCatalogItemDto,
  ProcessingJobDto,
  TaxonomySuggestionDto,
} from './processing-types';

const ProcessingReviewWorkspace = dynamic(
  () => import('./processing-review-workspace').then((m) => m.ProcessingReviewWorkspace),
  { loading: () => <CardBlockSkeleton /> },
);

type FlowStage = 'upload' | 'progress' | 'review';

interface PresignedTarget {
  uploadUrl: string;
  method: string;
  headers?: Record<string, string>;
}

async function uploadFileToTarget(file: File, target: PresignedTarget): Promise<void> {
  let res: Response;
  try {
    res = await fetch(target.uploadUrl, {
      method: target.method || 'PUT',
      headers: target.headers ?? { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch (err) {
    const isExternal = /^https?:\/\//i.test(target.uploadUrl);
    if (isExternal) {
      let host = 'storage externo';
      try {
        host = new URL(target.uploadUrl).host;
      } catch {
        // ignore
      }
      throw new Error(
        `Falha de conexão/CORS ao enviar "${file.name}" para ${host}. Verifique a política CORS (método PUT e origem da Vercel) e o R2_ACCOUNT_ID.`,
      );
    }
    throw err;
  }
  if (!res.ok) {
    throw new Error(`Falha no upload de "${file.name}" (${res.status}).`);
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function AutoProcessingFlow() {
  const [stage, setStage] = React.useState<FlowStage>('upload');

  // Passo 1: arquivos e modo de respostas
  const [boardHint, setBoardHint] = React.useState<'AUTO' | 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP'>(
    'AUTO',
  );
  const [showAdvancedBoard, setShowAdvancedBoard] = React.useState(false);
  const [dragOverSlot, setDragOverSlot] = React.useState<'exam' | 'key' | 'omr' | null>(null);
  const [examFile, setExamFile] = React.useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = React.useState<File | null>(null);
  const [answerKeyVersionType, setAnswerKeyVersionType] = React.useState<'FINAL' | 'PROVISIONAL'>(
    'FINAL',
  );
  const [answerMode, setAnswerMode] = React.useState<AnswerInputMode>('MANUAL');
  const [answerSheetFile, setAnswerSheetFile] = React.useState<File | null>(null);
  const [rawAnswersText, setRawAnswersText] = React.useState('');

  const [isStarting, setIsStarting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [errorDiagnostics, setErrorDiagnostics] =
    React.useState<ExtractionDiagnosticsJson | null>(null);
  const [showTechDetails, setShowTechDetails] = React.useState(false);
  const [copiedDiag, setCopiedDiag] = React.useState(false);

  // Passo 2 & 3: job em andamento / revisao
  const [job, setJob] = React.useState<ProcessingJobDto | null>(null);
  const [backgroundJobUpdate, setBackgroundJobUpdate] = React.useState<ProcessingJobDto | null>(
    null,
  );
  const [suggestions, setSuggestions] = React.useState<TaxonomySuggestionDto[]>([]);
  const [canonicalCatalog, setCanonicalCatalog] = React.useState<CanonicalCatalogItemDto[]>([]);
  const [reviewSubMode, setReviewSubMode] = React.useState<'pending' | 'grid' | 'text'>('pending');
  const [isResuming, setIsResuming] = React.useState(false);
  const [expandedStepsOverride, setExpandedStepsOverride] = React.useState<
    Partial<Record<StepKey, boolean>>
  >({});
  const lastAutoStepRef = React.useRef<StepKey | null>(null);
  const openedParallelReviewRef = React.useRef(false);
  const openingParallelReviewRef = React.useRef(false);
  const activeJobIdRef = React.useRef<string | null>(null);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    activeJobIdRef.current = job?.id ?? null;
  }, [job?.id]);

  const stepOrder: StepKey[] = React.useMemo(
    () => ['EXTRACT_EXAM', 'EXTRACT_KEY', 'EXTRACT_ANSWERS', 'CLASSIFY'],
    [],
  );

  const currentAutoOpenStep: StepKey | null = React.useMemo(() => {
    if (!job) return null;
    const legacyMap: Record<StepKey, string> = {
      EXTRACT_EXAM: 'EXTRACTING_PDF',
      EXTRACT_KEY: 'EXTRACTING_KEY',
      EXTRACT_ANSWERS: 'READING_OMR',
      CLASSIFY: 'CLASSIFYING',
    };
    const getStatus = (k: StepKey) => {
      const s = job.progressJson?.steps?.[k]?.status;
      if (s) return s;
      if (job.progressJson?.completedSteps?.includes(legacyMap[k])) return 'COMPLETED';
      if (job.status === legacyMap[k]) return 'RUNNING';
      return 'PENDING';
    };
    const running = stepOrder.find((k) => getStatus(k) === 'RUNNING');
    if (running) return running;
    const failed = stepOrder.find((k) => getStatus(k) === 'FAILED');
    return failed ?? null;
  }, [job, stepOrder]);

  // Sempre que a etapa ativa avanca, recolhe imediatamente a etapa concluida anterior
  React.useEffect(() => {
    if (currentAutoOpenStep && currentAutoOpenStep !== lastAutoStepRef.current) {
      lastAutoStepRef.current = currentAutoOpenStep;
      setExpandedStepsOverride({});
    }
  }, [currentAutoOpenStep]);

  const isMultipleChoiceBoard =
    boardHint === 'FGV' || boardHint === 'FCC' || boardHint === 'VUNESP';

  // Na previa local, se o usuario deixar em "Detectar automaticamente" e colar A ou D,
  // assume multipla escolha (A-E) para nao rejeitar respostas validas com falso erro.
  const previewLooksMultipleChoice =
    isMultipleChoiceBoard ||
    (boardHint === 'AUTO' && /(?:^|\d|\s)[ADad](?:\s|$|\b)/.test(rawAnswersText));

  const liveTextPreview = React.useMemo(
    () =>
      parseAnswersText(rawAnswersText, undefined, {
        questionType: previewLooksMultipleChoice ? 'SINGLE_CHOICE' : 'TRUE_FALSE',
      }),
    [rawAnswersText, previewLooksMultipleChoice],
  );

  const loadReviewBundle = React.useCallback(
    async (jobId: string, options?: { backgroundOnly?: boolean }) => {
      const res = await fetch(`/api/processing-jobs/${jobId}?includeReview=1`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          job: ProcessingJobDto;
          suggestions?: TaxonomySuggestionDto[];
          canonicalCatalog?: CanonicalCatalogItemDto[];
        };
      };
      if (res.ok && json.ok && json.data?.job) {
        const fetchedJob = json.data.job;
        setSuggestions(json.data.suggestions ?? []);
        setCanonicalCatalog(json.data.canonicalCatalog ?? []);
        if (options?.backgroundOnly) {
          setJob((prev) => ({
            ...fetchedJob,
            draftPayloadJson: prev?.draftPayloadJson ?? fetchedJob.draftPayloadJson,
            omrCropsJson:
              prev?.omrCropsJson && prev.omrCropsJson.length > 0
                ? prev.omrCropsJson
                : fetchedJob.omrCropsJson,
          }));
          setBackgroundJobUpdate(fetchedJob);
        } else {
          setJob(fetchedJob);
        }
        return fetchedJob;
      }
      return null;
    },
    [],
  );

  const activeJobId = job?.id ?? null;
  const activeJobStatus = job?.status ?? null;
  const activeJobWarningsCount = job?.warningsJson?.length ?? 0;

  // Polling leve enquanto o job estiver em processamento (continua em background quando grade manual ja abriu!)
  React.useEffect(() => {
    if (!activeJobId || stage === 'upload') return;
    if (
      activeJobStatus === 'READY_FOR_REVIEW' ||
      activeJobStatus === 'COMMITTED' ||
      activeJobStatus === 'FAILED'
    ) {
      return;
    }
    // Se a classificacao pausou com aviso, para o polling automatico ate o usuario retomar
    if (activeJobStatus === 'CLASSIFYING' && activeJobWarningsCount > 0) {
      return;
    }

    let cancelled = false;
    const pollOnce = async () => {
      try {
        const res = await fetch(`/api/processing-jobs/${activeJobId}`, { cache: 'no-store' });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { job: ProcessingJobDto; hasDraft?: boolean };
        };
        if (cancelled || !isMountedRef.current || activeJobIdRef.current !== activeJobId) return;
        if (!res.ok || !json.ok || !json.data?.job) return;
        const updated = json.data.job;
        const hasDraft = Boolean(
          json.data.hasDraft ?? updated.hasDraft ?? updated.draftPayloadJson,
        );

        // Preserva draftPayloadJson ja carregado em memoria (polling leve omite JSONB pesado)
        setJob((prev) => ({
          ...updated,
          hasDraft: hasDraft || Boolean(prev?.hasDraft) || Boolean(prev?.draftPayloadJson),
          draftPayloadJson: updated.draftPayloadJson ?? prev?.draftPayloadJson ?? null,
          omrCropsJson:
            updated.omrCropsJson && updated.omrCropsJson.length > 0
              ? updated.omrCropsJson
              : (prev?.omrCropsJson ?? []),
        }));

        if (stage === 'review') {
          if (updated.status === 'READY_FOR_REVIEW') {
            await loadReviewBundle(updated.id, { backgroundOnly: true });
          }
          return;
        }

        // Modo paralelo: assim que o caderno + rascunho base existem, abre a Grade Manual imediatamente!
        if (
          answerMode === 'MANUAL' &&
          updated.status === 'CLASSIFYING' &&
          hasDraft &&
          !openedParallelReviewRef.current &&
          !openingParallelReviewRef.current
        ) {
          openingParallelReviewRef.current = true;
          try {
            const bundleJob = await loadReviewBundle(updated.id);
            if (
              isMountedRef.current &&
              activeJobIdRef.current === updated.id &&
              bundleJob?.draftPayloadJson
            ) {
              openedParallelReviewRef.current = true;
              setReviewSubMode('grid');
              setBackgroundJobUpdate(bundleJob);
              setStage('review');
            }
          } finally {
            openingParallelReviewRef.current = false;
          }
          return;
        }

        if (updated.status === 'READY_FOR_REVIEW' && !openedParallelReviewRef.current) {
          const bundleJob = await loadReviewBundle(updated.id);
          if (
            isMountedRef.current &&
            activeJobIdRef.current === updated.id &&
            bundleJob?.draftPayloadJson
          ) {
            openedParallelReviewRef.current = true;
            setReviewSubMode(answerMode === 'MANUAL' ? 'grid' : 'pending');
            setStage('review');
          }
        }
      } catch {
        // Ignora erro transitorio no polling
      }
    };

    const timer = setInterval(() => {
      void pollOnce();
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    stage,
    activeJobId,
    activeJobStatus,
    activeJobWarningsCount,
    answerMode,
    loadReviewBundle,
  ]);

  async function handleStartProcessing(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setErrorDiagnostics(null);
    setShowTechDetails(false);
    setCopiedDiag(false);
    setExpandedStepsOverride({});
    setBackgroundJobUpdate(null);
    openedParallelReviewRef.current = false;
    openingParallelReviewRef.current = false;

    if (!examFile) {
      setErrorMessage('Selecione o PDF do caderno de prova para começar.');
      return;
    }
    if (answerMode === 'OMR' && !answerSheetFile) {
      setErrorMessage(
        'Selecione a foto/PDF da folha de respostas ou escolha outro modo de entrada.',
      );
      return;
    }

    setIsStarting(true);
    try {
      const createRes = await fetch('/api/processing-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answerInputMode: answerMode,
          answerKeyVersionType,
          boardHint,
          examFile: {
            fileName: examFile.name,
            mimeType: examFile.type || 'application/pdf',
            sizeBytes: examFile.size,
          },
          ...(answerKeyFile
            ? {
                answerKeyFile: {
                  fileName: answerKeyFile.name,
                  mimeType: answerKeyFile.type || 'application/pdf',
                  sizeBytes: answerKeyFile.size,
                },
              }
            : {}),
          ...(answerMode === 'OMR' && answerSheetFile
            ? {
                answerSheetFile: {
                  fileName: answerSheetFile.name,
                  mimeType: answerSheetFile.type || 'image/jpeg',
                  sizeBytes: answerSheetFile.size,
                },
              }
            : {}),
          ...(answerMode === 'TEXT' && rawAnswersText.trim()
            ? { rawAnswersText: rawAnswersText.trim() }
            : {}),
        }),
      });

      const created = (await createRes.json()) as {
        ok: boolean;
        data?: {
          job: ProcessingJobDto;
          uploadUrls: {
            exam: PresignedTarget;
            answerKey?: PresignedTarget;
            answerSheet?: PresignedTarget;
          };
        };
        error?: { message: string };
      };

      if (!createRes.ok || !created.ok || !created.data) {
        setErrorMessage(created.error?.message ?? 'Não foi possível iniciar o processamento.');
        return;
      }

      // Abre imediatamente o stepper em cascata na etapa 1 ("Extraindo caderno")
      setJob({
        ...created.data.job,
        status: 'EXTRACTING_PDF',
        progressJson: {
          stage: 'EXTRACTING_PDF',
          completedSteps: [],
          steps: {
            EXTRACT_EXAM: {
              status: 'RUNNING',
              current_detail: 'Enviando arquivo...',
              substeps: [{ label: 'Enviando arquivo...', status: 'RUNNING' }],
            },
          },
          message: 'Enviando arquivo...',
        },
      });
      setStage('progress');

      // Uploads diretos via presigned URL (ou endpoint local em dev)
      await uploadFileToTarget(examFile, created.data.uploadUrls.exam);
      if (answerKeyFile && created.data.uploadUrls.answerKey) {
        await uploadFileToTarget(answerKeyFile, created.data.uploadUrls.answerKey);
      }
      if (answerMode === 'OMR' && answerSheetFile && created.data.uploadUrls.answerSheet) {
        await uploadFileToTarget(answerSheetFile, created.data.uploadUrls.answerSheet);
      }

      const startRes = await fetch(`/api/processing-jobs/${created.data.job.id}/start`, {
        method: 'POST',
      });
      const started = (await startRes.json()) as {
        ok: boolean;
        data?: { job: ProcessingJobDto };
        error?: { message: string; diagnostics?: ExtractionDiagnosticsJson };
      };

      if (!startRes.ok || !started.ok || !started.data?.job) {
        setErrorMessage(started.error?.message ?? 'Falha ao executar o processamento da prova.');
        setErrorDiagnostics(started.error?.diagnostics ?? null);
        // Atualiza o job para refletir status FAILED no stepper
        try {
          const refreshed = await fetch(`/api/processing-jobs/${created.data.job.id}`, {
            cache: 'no-store',
          });
          const refreshedJson = (await refreshed.json()) as {
            ok: boolean;
            data?: { job: ProcessingJobDto; diagnostics?: ExtractionDiagnosticsJson | null };
          };
          if (refreshed.ok && refreshedJson.ok && refreshedJson.data?.job) {
            setJob(refreshedJson.data.job);
            if (!started.error?.diagnostics && refreshedJson.data.diagnostics) {
              setErrorDiagnostics(refreshedJson.data.diagnostics);
            }
          }
        } catch {
          // ignore refresh failure
        }
        return;
      }

      const finalJob = started.data.job;
      if (openedParallelReviewRef.current) {
        // Grade manual ja esta aberta em paralelo: mescla em background sem sobrescrever marcacoes
        setJob((prev) => ({
          ...finalJob,
          draftPayloadJson: prev?.draftPayloadJson ?? finalJob.draftPayloadJson,
          omrCropsJson:
            prev?.omrCropsJson && prev.omrCropsJson.length > 0
              ? prev.omrCropsJson
              : finalJob.omrCropsJson,
        }));
        setBackgroundJobUpdate(finalJob);
        if (finalJob.status === 'READY_FOR_REVIEW') {
          void loadReviewBundle(finalJob.id, { backgroundOnly: true });
        }
      } else {
        setJob(finalJob);
        if (finalJob.status === 'READY_FOR_REVIEW') {
          openedParallelReviewRef.current = true;
          await loadReviewBundle(finalJob.id);
          setReviewSubMode(answerMode === 'MANUAL' ? 'grid' : 'pending');
          setStage('review');
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao enviar arquivos.');
    } finally {
      setIsStarting(false);
    }
  }

  async function handleResumeClassification() {
    if (!job) return;
    setIsResuming(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/processing-jobs/${job.id}/resume-classification`, {
        method: 'POST',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { job: ProcessingJobDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data?.job) {
        setErrorMessage(json.error?.message ?? 'Não foi possível retomar a classificação.');
        return;
      }
      setJob(json.data.job);
      if (json.data.job.status === 'READY_FOR_REVIEW') {
        await loadReviewBundle(json.data.job.id);
        setReviewSubMode(answerMode === 'MANUAL' ? 'grid' : 'pending');
        setStage('review');
      }
    } catch {
      setErrorMessage('Erro de comunicação ao retomar classificação.');
    } finally {
      setIsResuming(false);
    }
  }

  async function openReviewDirectly(subMode: 'pending' | 'grid' | 'text') {
    if (!job) return;
    await loadReviewBundle(job.id);
    setReviewSubMode(subMode);
    setStage('review');
  }

  const omrFailedWarning = job?.warningsJson.find((w) =>
    w.toLowerCase().includes('folha') || w.toLowerCase().includes('omr'),
  );
  const isPausedClassifying =
    job?.status === 'CLASSIFYING' && (job.warningsJson?.length ?? 0) > 0;

  const isBackgroundClassifying =
    stage === 'review' && job?.status === 'CLASSIFYING' && (job.warningsJson?.length ?? 0) === 0;
  const backgroundProgressText =
    job?.progressJson?.batchesTotal && job.progressJson.batchesTotal > 0
      ? `Organizando matérias com IA (${job.progressJson.batchesDone ?? 0}/${job.progressJson.batchesTotal} lotes)...`
      : job?.progressJson?.message ?? 'Organizando matérias com IA em segundo plano...';

  if (stage === 'review' && job?.draftPayloadJson) {
    return (
      <ProcessingReviewWorkspace
        initialJob={job}
        initialSuggestions={suggestions}
        canonicalCatalog={canonicalCatalog}
        initialAnswerSubMode={reviewSubMode}
        isBackgroundClassifying={isBackgroundClassifying}
        backgroundProgressText={backgroundProgressText}
        backgroundJobUpdate={backgroundJobUpdate}
        onJobUpdated={(updated) => setJob(updated)}
      />
    );
  }

  const activeDiagnostics = errorDiagnostics ?? job?.progressJson?.diagnostics ?? null;

  async function handleCopyDiagnostics() {
    if (!activeDiagnostics) return;
    const payload = JSON.stringify(
      {
        error: errorMessage,
        diagnostics: activeDiagnostics,
      },
      null,
      2,
    );
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-5">
      {errorMessage ? (
        <Alert variant="error" role="alert" className="space-y-2.5">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{errorMessage}</span>
          </div>

          {activeDiagnostics ? (
            <div className="border-t border-current/15 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTechDetails((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-2 opacity-90 hover:opacity-100"
                >
                  {showTechDetails ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {showTechDetails ? 'Ocultar detalhes técnicos' : 'Ver detalhes técnicos'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyDiagnostics()}
                  className="inline-flex items-center gap-1 rounded border border-current/25 px-2 py-0.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {copiedDiag ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedDiag ? 'Diagnóstico copiado' : 'Copiar diagnóstico'}
                </button>
              </div>

              {showTechDetails ? (
                <div className="mt-2.5 space-y-2 rounded bg-black/5 p-3 text-xs dark:bg-black/30">
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div>
                      <span className="opacity-70">Etapa da falha: </span>
                      <span className="font-mono font-semibold">{activeDiagnostics.stage}</span>
                    </div>
                    <div>
                      <span className="opacity-70">Banca detectada: </span>
                      <span className="font-mono font-semibold">
                        {activeDiagnostics.detected_board}
                      </span>
                    </div>
                    <div>
                      <span className="opacity-70">Páginas no PDF: </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {activeDiagnostics.pages_total}
                      </span>
                    </div>
                    <div>
                      <span className="opacity-70">OCR aplicado: </span>
                      <span className="font-mono font-semibold">
                        {activeDiagnostics.ocr_applied
                          ? `Sim (${activeDiagnostics.ocr_provider ?? 'ocr_space'}${activeDiagnostics.ocr_fallback_used ? ` · fallback: ${activeDiagnostics.ocr_fallback_used}` : ''})`
                          : 'Não'}
                      </span>
                    </div>
                    <div>
                      <span className="opacity-70">Caracteres antes do OCR: </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {activeDiagnostics.chars_before_ocr.toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <div>
                      <span className="opacity-70">Caracteres após o OCR: </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {activeDiagnostics.chars_after_ocr.toLocaleString('pt-BR')}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="opacity-70">Status dos chunks: </span>
                    <span className="font-mono break-words">{activeDiagnostics.chunks_summary}</span>
                  </div>
                  {typeof activeDiagnostics.extracted_count === 'number' &&
                  typeof activeDiagnostics.expected_total === 'number' ? (
                    <div>
                      <span className="opacity-70">Completude: </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {activeDiagnostics.extracted_count} / {activeDiagnostics.expected_total} questões
                      </span>
                      {activeDiagnostics.missing_question_numbers &&
                      activeDiagnostics.missing_question_numbers.length > 0 ? (
                        <span className="ml-2 font-mono opacity-90">
                          (faltando: {activeDiagnostics.missing_question_numbers.join(', ')})
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {activeDiagnostics.context_snippets &&
                  activeDiagnostics.context_snippets.length > 0 ? (
                    <div className="space-y-1">
                      <span className="block opacity-70">Trechos próximos às lacunas:</span>
                      <ul className="space-y-1 font-mono text-[11px]">
                        {activeDiagnostics.context_snippets.map((snip) => (
                          <li
                            key={`${snip.missing}-${snip.after_question}`}
                            className="rounded border border-current/15 bg-black/5 px-2 py-1 dark:bg-black/40"
                          >
                            <strong>Q{snip.missing}</strong> (após Q{snip.after_question}):{' '}
                            <span className="opacity-85">“{snip.excerpt}”</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {activeDiagnostics.gap_recovery_debug ? (
                    <div className="space-y-1">
                      <span className="block opacity-70">
                        Debug do Resgate IA ({activeDiagnostics.gap_recovery_debug.windows_sent}{' '}
                        janela(s) enviada(s)):
                      </span>
                      <ul className="space-y-1 font-mono text-[11px]">
                        {activeDiagnostics.gap_recovery_debug.window_details.map((wd, idx) => (
                          <li
                            key={`gr-win-${idx}`}
                            className="rounded border border-current/15 bg-black/5 px-2 py-1 dark:bg-black/40"
                          >
                            <strong>Janela {idx + 1}</strong> · faltando: [{wd.missing_numbers.join(', ')}] ·{' '}
                            {wd.text_window_chars.toLocaleString('pt-BR')} chars · recuperadas: [
                            {wd.recovered_numbers.join(', ') || 'nenhuma'}]
                            {wd.error ? (
                              <span className="ml-1 text-[var(--status-incorrect-fg)]">
                                · erro: {wd.error}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div>
                    <span className="opacity-70">Motivo: </span>
                    <span className="break-words">{activeDiagnostics.reason}</span>
                  </div>
                  {activeDiagnostics.text_sample ? (
                    <div className="space-y-1">
                      <span className="block opacity-70">Prévia do texto extraído (400 chars):</span>
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-current/15 bg-black/5 p-2 font-mono text-[11px] leading-relaxed dark:bg-black/40">
                        {activeDiagnostics.text_sample}
                      </pre>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </Alert>
      ) : null}

      {/* PASSO 1: UPLOAD INTUITIVO COM DRAG & DROP */}
      {stage === 'upload' ? (
        <form onSubmit={handleStartProcessing} className="space-y-5">
          <Card>
            <CardContent className="space-y-5 pt-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Caderno de prova (Drag & Drop) */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSlot('exam');
                  }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverSlot(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) setExamFile(file);
                  }}
                  className={`relative rounded-[var(--radius-md)] border-2 border-dashed p-5 transition-colors ${
                    dragOverSlot === 'exam'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10'
                      : examFile
                        ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] hover:border-[var(--brand-primary)]'
                  }`}
                >
                  <label className="flex cursor-pointer flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <FileText
                          className={`h-4 w-4 ${examFile ? 'text-[var(--status-correct-fg)]' : 'text-[var(--brand-primary)]'}`}
                          aria-hidden="true"
                        />
                        Caderno de prova (PDF)
                      </span>
                      <Badge variant={examFile ? 'correct' : 'neutral'}>
                        {examFile ? 'Pronto ✓' : 'Obrigatório'}
                      </Badge>
                    </div>
                    {examFile ? (
                      <div className="flex items-center justify-between gap-2 pr-1">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {examFile.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {formatFileSize(examFile.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Remover caderno de prova"
                          onClick={(e) => {
                            e.preventDefault();
                            setExamFile(null);
                          }}
                          className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-black/10 hover:text-[var(--text-primary)] dark:hover:bg-white/10"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Arraste o PDF aqui ou <span className="font-medium text-[var(--brand-primary)] underline underline-offset-2">clique para selecionar</span>
                      </p>
                    )}
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={(e) => setExamFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                      aria-label="Upload do caderno de prova em PDF"
                    />
                  </label>
                </div>

                {/* Gabarito oficial (Drag & Drop) */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSlot('key');
                  }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverSlot(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) setAnswerKeyFile(file);
                  }}
                  className={`space-y-2 rounded-[var(--radius-md)] border-2 border-dashed p-5 transition-colors ${
                    dragOverSlot === 'key'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10'
                      : answerKeyFile
                        ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] hover:border-[var(--brand-primary)]'
                  }`}
                >
                  <label className="flex cursor-pointer flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <Upload
                          className={`h-4 w-4 ${answerKeyFile ? 'text-[var(--status-correct-fg)]' : 'text-[var(--brand-primary)]'}`}
                          aria-hidden="true"
                        />
                        Gabarito oficial (PDF)
                      </span>
                      <Badge variant={answerKeyFile ? 'correct' : 'neutral'}>
                        {answerKeyFile ? 'Pronto ✓' : 'Recomendado'}
                      </Badge>
                    </div>
                    {answerKeyFile ? (
                      <div className="flex items-center justify-between gap-2 pr-1">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {answerKeyFile.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {formatFileSize(answerKeyFile.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Remover gabarito oficial"
                          onClick={(e) => {
                            e.preventDefault();
                            setAnswerKeyFile(null);
                          }}
                          className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-black/10 hover:text-[var(--text-primary)] dark:hover:bg-white/10"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Arraste o PDF aqui ou <span className="font-medium text-[var(--brand-primary)] underline underline-offset-2">clique para selecionar</span>
                      </p>
                    )}
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={(e) => setAnswerKeyFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                      aria-label="Upload do gabarito oficial em PDF"
                    />
                  </label>

                  <div className="flex items-center gap-2 pt-0.5">
                    <label
                      htmlFor="key-version-type"
                      className="text-[11px] text-[var(--text-secondary)]"
                    >
                      Versão:
                    </label>
                    <select
                      id="key-version-type"
                      value={answerKeyVersionType}
                      onChange={(e) =>
                        setAnswerKeyVersionType(e.target.value as 'FINAL' | 'PROVISIONAL')
                      }
                      className="h-7 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      <option value="FINAL">Definitivo</option>
                      <option value="PROVISIONAL">Preliminar</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* 3 opcoes de entrada das respostas do candidato (linguagem humana) */}
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Como você quer informar suas respostas?
                </h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {[
                    {
                      mode: 'MANUAL' as const,
                      title: 'Marcar no cartão-resposta',
                      desc: isMultipleChoiceBoard
                        ? 'Abre em paralelo · teclas A–E'
                        : 'Abre em paralelo · teclas C / E',
                      icon: Grid,
                    },
                    {
                      mode: 'TEXT' as const,
                      title: 'Colar minhas respostas',
                      desc: isMultipleChoiceBoard
                        ? 'Ex.: ABECD ou 1A 2D 3-'
                        : 'Ex.: CEECC ou 1C 2E 3-',
                      icon: Type,
                    },
                    {
                      mode: 'OMR' as const,
                      title: 'Enviar cartão-resposta',
                      desc: 'Foto ou PDF da folha marcada',
                      icon: Camera,
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = answerMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setAnswerMode(opt.mode)}
                        className={`rounded-[var(--radius-md)] border p-3.5 text-left transition-all ${
                          active
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/40'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${active ? 'text-[var(--brand-primary)]' : 'text-[var(--text-secondary)]'}`}
                          aria-hidden="true"
                        />
                        <p className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                          {opt.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {answerMode === 'MANUAL' ? (
                  <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
                    <Grid
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                      aria-hidden="true"
                    />
                    <p>
                      <strong className="text-[var(--text-primary)]">Sem espera pela IA:</strong>{' '}
                      assim que lermos o caderno (instantâneo se a prova já foi enviada), o
                      cartão-resposta digital abre automaticamente para você marcar enquanto
                      classificamos as matérias em segundo plano.
                    </p>
                  </div>
                ) : null}

                {answerMode === 'OMR' ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverSlot('omr');
                    }}
                    onDragLeave={() => setDragOverSlot(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverSlot(null);
                      const file = e.dataTransfer.files?.[0];
                      if (file) setAnswerSheetFile(file);
                    }}
                    className={`space-y-2 rounded-[var(--radius-md)] border-2 border-dashed p-4 transition-colors ${
                      dragOverSlot === 'omr'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {answerSheetFile
                          ? `Cartão selecionado: ${answerSheetFile.name} (${formatFileSize(answerSheetFile.size)})`
                          : 'Arraste ou clique para enviar JPG, PNG, WEBP ou PDF da folha'}
                      </span>
                      <Badge variant={answerSheetFile ? 'correct' : 'neutral'}>
                        {answerSheetFile ? 'Pronto ✓' : 'Selecionar'}
                      </Badge>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(e) => setAnswerSheetFile(e.target.files?.[0] ?? null)}
                        className="sr-only"
                        aria-label="Upload da folha de respostas"
                      />
                    </label>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Se alguma marcação ficar ilegível, você poderá ajustá-la depois sem perder a
                      prova nem o gabarito.
                    </p>
                  </div>
                ) : null}

                {answerMode === 'TEXT' ? (
                  <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4">
                    <textarea
                      rows={4}
                      value={rawAnswersText}
                      onChange={(e) => setRawAnswersText(e.target.value)}
                      placeholder={
                        isMultipleChoiceBoard
                          ? 'Ex.: ABECD-A... ou 1A 2D 3- 4E (use -, . ou _ para branco)'
                          : 'Ex.: CEECC-EC... ou 1C 2E 3- 4: C (use -, ., _ ou B para branco)'
                      }
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono text-xs text-[var(--text-primary)]"
                    />
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                      <span>
                        Reconhecidas:{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">
                          {liveTextPreview.items.filter((i) => i.status === 'ANSWERED').length}
                        </strong>
                      </span>
                      <span>
                        Em branco:{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">
                          {liveTextPreview.items.filter((i) => i.status === 'BLANK').length}
                        </strong>
                      </span>
                      {liveTextPreview.errors.length > 0 ? (
                        <span className="text-[var(--status-incorrect-fg)]">
                          {liveTextPreview.errors[0]}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Configuracoes opcionais recolhidas (banca detectada automaticamente) */}
              <div className="border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => setShowAdvancedBoard((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {showAdvancedBoard ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Configurações opcionais (banca detectada automaticamente)
                </button>
                {showAdvancedBoard ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="board-hint-select"
                        className="text-xs font-medium text-[var(--text-primary)]"
                      >
                        Banca
                      </label>
                      <select
                        id="board-hint-select"
                        value={boardHint}
                        onChange={(e) =>
                          setBoardHint(
                            e.target.value as 'AUTO' | 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP',
                          )
                        }
                        className="h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                      >
                        <option value="AUTO">Detectar automaticamente</option>
                        <option value="CEBRASPE">Cebraspe (Certo/Errado)</option>
                        <option value="FGV">FGV</option>
                        <option value="FCC">FCC</option>
                        <option value="VUNESP">VUNESP</option>
                      </select>
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      Regra sugerida:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {isMultipleChoiceBoard ? '+1 / 0 / 0' : '+1 / -1 / 0'}
                      </strong>{' '}
                      (editável depois)
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  loading={isStarting}
                  loadingText="Enviando arquivos..."
                  disabled={!examFile}
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Começar leitura da prova
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      ) : null}

      {/* PASSO 2: PROGRESSO */}
      {stage === 'progress' && job ? (
        <Card>
          <CardContent className="space-y-5 pt-6">
            {job.reusedExamSource ? (
              <div className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-3 py-1.5 text-xs font-medium text-[var(--status-correct-fg)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {job.progressJson?.steps?.CLASSIFY?.summary ===
                'Assuntos reaproveitados da base'
                  ? 'Prova já catalogada — extração e IA reaproveitadas (0 tokens)'
                  : 'Prova já catalogada — extração reaproveitada (classificando assuntos)'}
              </div>
            ) : null}

            {answerMode === 'MANUAL' && job.status !== 'FAILED' ? (
              <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                <Grid
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                  aria-hidden="true"
                />
                <span>
                  <strong>Modo Grade Manual:</strong> assim que terminarmos a análise acima,
                  abriremos automaticamente a grade completa para você marcar suas respostas.
                </span>
              </div>
            ) : null}

            <div className="space-y-2.5">
              {(
                [
                  {
                    stepKey: 'EXTRACT_EXAM' as StepKey,
                    legacyKey: 'EXTRACTING_PDF',
                    title: 'Extraindo caderno',
                  },
                  {
                    stepKey: 'EXTRACT_KEY' as StepKey,
                    legacyKey: 'EXTRACTING_KEY',
                    title: 'Lendo gabarito',
                  },
                  {
                    stepKey: 'EXTRACT_ANSWERS' as StepKey,
                    legacyKey: 'READING_OMR',
                    title: 'Lendo respostas',
                  },
                  {
                    stepKey: 'CLASSIFY' as StepKey,
                    legacyKey: 'CLASSIFYING',
                    title: 'Classificando assuntos',
                  },
                ] as const
              ).map((item) => {
                const stepData: StepProgressJson | undefined = job.progressJson?.steps?.[item.stepKey];
                const legacyDone = Boolean(job.progressJson?.completedSteps?.includes(item.legacyKey));
                const legacyCurrent = job.status === item.legacyKey;
                const status = stepData?.status ?? (legacyDone ? 'COMPLETED' : legacyCurrent ? 'RUNNING' : 'PENDING');
                const isRunning = status === 'RUNNING';
                const isDone = status === 'COMPLETED';
                const isFailed = status === 'FAILED';

                const defaultOpen = currentAutoOpenStep === item.stepKey;
                const isOpen =
                  expandedStepsOverride[item.stepKey] !== undefined
                    ? Boolean(expandedStepsOverride[item.stepKey])
                    : defaultOpen;

                const substeps =
                  stepData?.substeps && stepData.substeps.length > 0
                    ? stepData.substeps
                    : isRunning
                      ? [
                          {
                            label:
                              stepData?.current_detail ||
                              job.progressJson?.message ||
                              (item.stepKey === 'EXTRACT_EXAM'
                                ? 'Enviando arquivo...'
                                : `${item.title}...`),
                            status: 'RUNNING' as const,
                          },
                        ]
                      : [];

                const canToggle = substeps.length > 0 || isDone || isFailed;

                return (
                  <div
                    key={item.stepKey}
                    className={`overflow-hidden rounded-[var(--radius-md)] border transition-colors ${
                      isFailed
                        ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)]'
                        : isRunning
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10'
                          : isDone
                            ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!canToggle}
                      onClick={() =>
                        setExpandedStepsOverride((prev) => ({
                          ...prev,
                          [item.stepKey]: !isOpen,
                        }))
                      }
                      className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm ${
                        isFailed
                          ? 'font-medium text-[var(--status-incorrect-fg)]'
                          : isRunning
                            ? 'font-medium text-[var(--text-primary)]'
                            : isDone
                              ? 'text-[var(--status-correct-fg)]'
                              : 'text-[var(--text-secondary)]'
                      } ${canToggle ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        {isFailed ? (
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : isDone ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : isRunning ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                        ) : (
                          <span className="h-4 w-4 shrink-0 rounded-full border border-current opacity-40" />
                        )}
                        <span className="truncate">{item.title}</span>
                      </span>

                      <span className="flex shrink-0 items-center gap-2">
                        {isDone && stepData?.summary ? (
                          <span className="hidden text-xs opacity-90 sm:inline">
                            {stepData.summary}
                          </span>
                        ) : null}
                        {canToggle ? (
                          isOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                          )
                        ) : null}
                      </span>
                    </button>

                    {/* Cascata com transicao suave em CSS grid-template-rows */}
                    <div
                      className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${
                        isOpen && substeps.length > 0 ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <ul className="space-y-1.5 border-t border-current/15 bg-black/[0.03] px-4 py-2.5 text-xs dark:bg-black/20">
                          {isDone && stepData?.summary ? (
                            <li className="font-medium sm:hidden">{stepData.summary}</li>
                          ) : null}
                          {substeps.map((sub, subIdx) => (
                            <li
                              key={`${item.stepKey}-sub-${subIdx}`}
                              className={`flex items-start gap-2 ${
                                sub.status === 'FAILED'
                                  ? 'font-medium text-[var(--status-incorrect-fg)]'
                                  : sub.status === 'RUNNING'
                                    ? 'font-medium text-[var(--text-primary)]'
                                    : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {sub.status === 'FAILED' ? (
                                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : sub.status === 'RUNNING' ? (
                                <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                              ) : (
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                              )}
                              <span className="break-words">{sub.label}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {omrFailedWarning ? (
              <Alert variant="warning" className="space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{omrFailedWarning}</span>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openReviewDirectly('grid')}
                  >
                    Preencher na grade manual
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openReviewDirectly('text')}
                  >
                    Colar/digitar em texto
                  </Button>
                </div>
              </Alert>
            ) : null}

            {isPausedClassifying ? (
              <Alert variant="warning" className="space-y-2">
                <p className="font-medium">
                  A classificação pausou temporariamente (progresso salvo: lote{' '}
                  {job.progressJson?.batchesDone ?? 0} de {job.progressJson?.batchesTotal ?? '?'}).
                </p>
                {job.progressJson?.classifierError || job.errorLog ? (
                  <p className="break-words text-xs opacity-90">
                    {job.progressJson?.classifierError || job.errorLog}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isResuming}
                    onClick={handleResumeClassification}
                  >
                    {isResuming ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    Continuar classificação
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openReviewDirectly(answerMode === 'MANUAL' ? 'grid' : 'pending')}
                  >
                    {answerMode === 'MANUAL'
                      ? 'Abrir grade manual agora'
                      : 'Ir para revisão mesmo assim'}
                  </Button>
                </div>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
