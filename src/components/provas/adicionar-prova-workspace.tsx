'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AutoProcessingFlow } from './auto-processing-flow';
import ParallelCorrection from './parallel-correction';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatScoringRuleHuman, formatVoidPolicyHuman } from '@/lib/human-formatters';
import type { VoidPolicy } from '@/modules/assessment/engine';
import type { CategoryResolutionItem } from '@/modules/imports/contract';
import type { ImportPreviewResult } from '@/modules/imports/service';

interface AdicionarProvaWorkspaceProps {
  masterPromptText: string;
  localReader?: boolean;
  defaultToParallel?: boolean;
}

export function AdicionarProvaWorkspace({
  masterPromptText,
  localReader,
  defaultToParallel = false,
}: AdicionarProvaWorkspaceProps) {
  const [parallel, setParallel] = React.useState(Boolean(localReader && defaultToParallel));
  const router = useRouter();
  const [entryTab, setEntryTab] = React.useState<'auto' | 'manual_json'>('auto');
  const [step, setStep] = React.useState<1 | 2 | 3>(1);

  // Etapa 1: Identificacao basica + arquivo/conteudo estruturado
  const [examName, setExamName] = React.useState('');
  const [rawContent, setRawContent] = React.useState('');
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = React.useState(false);
  const [promptCopied, setPromptCopied] = React.useState(false);
  const [isValidating, setIsValidating] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Etapa 2: Conferencia
  const [preview, setPreview] = React.useState<ImportPreviewResult | null>(null);
  const [overrideDuplicate, setOverrideDuplicate] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const hasStructuredContent = rawContent.trim().length > 0;

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(masterPromptText);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2500);
    } catch {
      setErrorMessage('Não foi possível copiar o modelo automaticamente.');
    }
  }

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    try {
      const text = await file.text();
      setRawContent(text);
      setFileName(file.name);
    } catch {
      setErrorMessage('Não foi possível ler o arquivo selecionado.');
    }
  }

  async function handleProceedToReview(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!hasStructuredContent) {
      setErrorMessage(
        'Envie o arquivo da prova estruturada ou cole o conteúdo gerado pela IA para continuar.',
      );
      return;
    }

    setIsValidating(true);
    try {
      let normalizedJson = rawContent.trim();
      const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(normalizedJson);
      if (fenceMatch?.[1]) {
        normalizedJson = fenceMatch[1].trim();
      }

      const res = await fetch('/api/imports/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawJson: normalizedJson,
        }),
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { preview: ImportPreviewResult };
        error?: { message: string };
      };

      if (!res.ok || !payload.ok || !payload.data) {
        setErrorMessage(
          payload.error?.message ??
            'Não foi possível ler os dados da prova. Verifique se o conteúdo está completo.',
        );
        return;
      }

      const prev = payload.data.preview;
      if (prev.blockingErrorCount > 0) {
        const firstErr = prev.issues.find((i) => i.severity === 'ERROR');
        setErrorMessage(
          firstErr?.message ??
            'Foram encontrados problemas nos dados da prova que impedem continuar.',
        );
        return;
      }

      setPreview(prev);
      if (!examName.trim() && prev.examPreview?.title) {
        setExamName(prev.examPreview.title);
      }
      setStep(2);
    } catch {
      setErrorMessage('Erro de comunicação ao conferir os dados da prova.');
    } finally {
      setIsValidating(false);
    }
  }

  async function handleConfirmAndCalculate() {
    if (!preview?.previewBatchId) return;
    setErrorMessage(null);
    setIsSubmitting(true);
    setStep(3);

    try {
      const categoryResolutions: Record<string, CategoryResolutionItem> = {};
      for (const c of preview.unknownCategories) {
        categoryResolutions[c.pathKey] = { action: 'CREATE_CATEGORY' };
      }

      // Atualiza o progresso visual caso a gravacao de muitas questoes leve alguns segundos
      const commitRes = await fetch('/api/imports/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previewBatchId: preview.previewBatchId,
          categoryResolutions,
          allowWarnings: true,
          overrideDuplicateHash: overrideDuplicate,
          examOverrides:
            examName.trim() && examName.trim() !== preview.examPreview?.title
              ? { title: examName.trim() }
              : undefined,
        }),
      });

      const commitPayload = (await commitRes.json()) as {
        ok: boolean;
        data?: { result: { examId: string } };
        error?: { message: string };
      };

      if (!commitRes.ok || !commitPayload.ok || !commitPayload.data?.result.examId) {
        setStep(2);
        setErrorMessage(
          commitPayload.error?.message ?? 'Não foi possível salvar a prova. Tente novamente.',
        );
        return;
      }

      const newExamId = commitPayload.data.result.examId;

      // Calcula o resultado automaticamente antes de abrir a tela da prova
      await fetch(`/api/exams/${newExamId}/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triggerReason: 'CONCLUDE_EVALUATION' }),
      }).catch(() => undefined);

      router.push(`/provas/${newExamId}`);
      router.refresh();
    } catch {
      setStep(2);
      setErrorMessage('Erro inesperado ao processar a prova. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={`mx-auto space-y-6 ${entryTab === 'auto' ? 'max-w-5xl' : 'max-w-3xl'}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href="/provas"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Voltar para Minhas Provas
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Adicionar Prova
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {entryTab === 'auto'
              ? 'Envie o PDF do caderno e do gabarito para corrigir e diagnosticar seu desempenho.'
              : 'Modo avançado: importe um arquivo JSON estruturado manualmente.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setEntryTab((prev) => (prev === 'auto' ? 'manual_json' : 'auto'))}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          {entryTab === 'auto' ? (
            <>
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Modo avançado: Importar JSON
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              Voltar para envio por PDF
            </>
          )}
        </button>
      </div>

      {entryTab === 'auto' ? (
        <>
          {localReader && parallel ? <ParallelCorrection /> : <AutoProcessingFlow />}
          {localReader && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                aria-pressed={parallel}
                onClick={() => setParallel(!parallel)}
              >
                {parallel ? 'Usar envio clássico (por etapas)' : 'Voltar para correção rápida'}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          {/* Stepper minimalista em pilulas */}
          <ol className="grid grid-cols-3 gap-2" aria-label="Etapas para adicionar prova">
            {[
              { num: 1, label: '1. Dados e Materiais' },
              { num: 2, label: '2. Conferência' },
              { num: 3, label: '3. Resultado' },
            ].map((item) => {
              const isCurrent = step === item.num;
              const isDone = step > item.num;
              return (
                <li
                  key={item.num}
                  className={`rounded-[var(--radius-pill)] border px-3 py-2 text-center text-xs font-medium transition-all sm:text-sm ${
                    isCurrent
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-[0_2px_10px_-2px_var(--accent-prism-glow)]'
                      : isDone
                        ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {item.label}
                </li>
              );
            })}
          </ol>

          {errorMessage ? (
            <Alert variant="error" role="alert" className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </Alert>
          ) : null}

          {/* ETAPA 1 */}
          {step === 1 ? (
            <form onSubmit={handleProceedToReview} className="space-y-5">
              <Card>
                <CardContent className="space-y-5 pt-6">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="new-exam-name"
                      className="block text-sm font-medium text-[var(--text-primary)]"
                    >
                      Nome da prova{' '}
                      <span className="font-normal text-[var(--text-secondary)]">(opcional)</span>
                    </label>
                    <Input
                      id="new-exam-name"
                      placeholder="Ex.: Simulado INSS 2026 — Técnico do Seguro Social"
                      value={examName}
                      onChange={(e) => setExamName(e.target.value)}
                    />
                    <p className="text-xs text-[var(--text-secondary)]">
                      Se deixar em branco, usaremos o nome informado no arquivo da prova.
                    </p>
                  </div>

                  {/* 3 materiais em uma unica visao limpa */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        Materiais da prova
                      </h2>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCopyPrompt}
                      >
                        {promptCopied ? (
                          <>
                            <Check className="mr-1.5 h-3.5 w-3.5 text-[var(--status-correct-fg)]" />
                            Instruções copiadas
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
                            Copiar modelo para ChatGPT / Gemini
                          </>
                        )}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {[
                        { title: '1. Prova limpa', desc: 'Questões e matérias' },
                        { title: '2. Gabarito oficial', desc: 'Respostas oficiais e anuladas' },
                        { title: '3. Suas respostas', desc: 'Marcações e em branco' },
                      ].map((mat) => (
                        <div
                          key={mat.title}
                          className={`rounded-[var(--radius-md)] border p-3.5 transition-all ${
                            hasStructuredContent
                              ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
                              : 'border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {mat.title}
                            </span>
                            <Badge variant={hasStructuredContent ? 'correct' : 'neutral'}>
                              {hasStructuredContent ? 'Adicionado ✓' : 'Pendente'}
                            </Badge>
                          </div>
                          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                            {mat.desc}
                          </p>
                        </div>
                      ))}
                    </div>

                    {/* Upload ou colagem guiada */}
                    <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-5 text-center">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,.txt,application/json,text/plain"
                        onChange={handleFileSelect}
                        className="sr-only"
                        aria-label="Selecionar arquivo da prova"
                      />
                      <FileText
                        className="mx-auto h-8 w-8 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
                        {fileName
                          ? `Arquivo selecionado: ${fileName}`
                          : 'Envie o arquivo da prova estruturada'}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Use o botão &ldquo;Copiar modelo para ChatGPT / Gemini&rdquo; acima para
                        gerar o arquivo com a prova, o gabarito e suas respostas. Você também poderá
                        ajustar qualquer resposta depois.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Upload className="mr-1.5 h-3.5 w-3.5" />
                          Selecionar arquivo
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setShowPasteBox((prev) => !prev)}
                        >
                          {showPasteBox ? 'Ocultar campo de texto' : 'Colar conteúdo manualmente'}
                        </Button>
                      </div>
                    </div>

                    {showPasteBox ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="paste-exam-content"
                          className="block text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Cole aqui o conteúdo gerado pela IA
                        </label>
                        <textarea
                          id="paste-exam-content"
                          rows={8}
                          value={rawContent}
                          onChange={(e) => {
                            setRawContent(e.target.value);
                            setFileName(null);
                          }}
                          placeholder="Cole aqui o resultado estruturado da sua prova..."
                          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="flex justify-end pt-2">
                    <Button type="submit" disabled={isValidating || !hasStructuredContent}>
                      {isValidating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                      Continuar para conferência
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </form>
          ) : null}

          {/* ETAPA 2: CONFERENCIA */}
          {step === 2 && preview ? (
            <Card>
              <CardContent className="space-y-5 pt-6">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      Confira os dados antes de calcular
                    </h2>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      Revise o resumo abaixo. Após confirmar, calcularemos seu resultado
                      automaticamente.
                    </p>
                  </div>
                  {preview.schemaVersion ? (
                    <Badge variant="info">Formato v{preview.schemaVersion}</Badge>
                  ) : null}
                </div>

                {preview.duplicateNotice ? (
                  <Alert variant="warning">
                    <p className="font-medium">
                      Uma prova idêntica já foi registrada anteriormente.
                    </p>
                    <label className="mt-2 flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={overrideDuplicate}
                        onChange={(e) => setOverrideDuplicate(e.target.checked)}
                      />
                      Quero registrar esta prova novamente mesmo assim
                    </label>
                  </Alert>
                ) : null}

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                    <dt className="text-xs text-[var(--text-secondary)]">Prova</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {examName.trim() || preview.examPreview?.title || 'Sem título'}
                    </dd>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {[preview.examPreview?.contest, preview.examPreview?.board]
                        .filter(Boolean)
                        .join(' · ') || 'Concurso / Banca não informados'}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                    <dt className="text-xs text-[var(--text-secondary)]">Regra de pontuação</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {preview.examPreview
                        ? formatScoringRuleHuman({
                            pointsPerCorrect: preview.examPreview.scoringRule.pointsPerCorrect,
                            pointsPerWrong: preview.examPreview.scoringRule.pointsPerWrong,
                            pointsPerBlank: preview.examPreview.scoringRule.pointsPerBlank,
                          })
                        : 'Padrão da prova'}
                    </dd>
                    {preview.examPreview?.scoringRule.voidPolicy ? (
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {formatVoidPolicyHuman(
                          preview.examPreview.scoringRule.voidPolicy as VoidPolicy,
                        )}
                      </p>
                    ) : null}
                  </div>
                </dl>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-3 text-center">
                    <p className="text-xs text-[var(--text-secondary)]">Questões</p>
                    <p className="mt-1 text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {preview.summary.totalQuestions}
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-3 text-center">
                    <p className="text-xs text-[var(--text-secondary)]">Válidas</p>
                    <p className="mt-1 text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {Math.max(
                        0,
                        preview.summary.totalQuestions -
                          preview.summary.voidQuestionsCount -
                          preview.summary.missingOfficialAnswerCount,
                      )}
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-3 text-center">
                    <p className="text-xs text-[var(--text-secondary)]">Sem gabarito</p>
                    <p className="mt-1 text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {preview.summary.missingOfficialAnswerCount}
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-3 text-center">
                    <p className="text-xs text-[var(--text-secondary)]">Anuladas</p>
                    <p className="mt-1 text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {preview.summary.voidQuestionsCount}
                    </p>
                  </div>
                </div>

                {preview.unknownCategories.length > 0 ? (
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
                    <CheckCircle2
                      className="mr-1.5 inline h-4 w-4 text-[var(--status-correct-fg)]"
                      aria-hidden="true"
                    />
                    As novas matérias e assuntos encontrados nesta prova serão organizados
                    automaticamente no seu desempenho.
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={() => setStep(1)}>
                    Voltar e ajustar
                  </Button>
                  <Button
                    type="button"
                    onClick={handleConfirmAndCalculate}
                    disabled={
                      isSubmitting || (Boolean(preview.duplicateNotice) && !overrideDuplicate)
                    }
                  >
                    Confirmar e ver resultado
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* ETAPA 3: PROCESSANDO */}
          {step === 3 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                <Loader2
                  className="h-8 w-8 animate-spin text-[var(--brand-primary)]"
                  aria-hidden="true"
                />
                <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
                  Calculando resultado da sua prova...
                </h2>
                <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
                  Salvando as questões, organizando matérias e calculando seu desempenho. Isso pode
                  levar alguns instantes em provas grandes.
                </p>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
