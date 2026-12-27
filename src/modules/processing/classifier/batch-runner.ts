import 'server-only';
import { eq } from 'drizzle-orm';
import {
  compactV2ImportSchema,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import type { AppDatabase } from '@/server/db';
import { UsageTelemetryService } from '@/modules/usage/service';
import { CIRCUIT_BREAKER_MESSAGE } from '@/modules/usage/types';
import { processingJobs } from '@/server/db/schema';
import {
  ensureCanonicalTaxonomyPath,
  loadCanonicalTaxonomyCatalog,
  seedCanonicalTaxonomy,
} from '@/server/db/seeds/canonical-taxonomy';
import {
  ClassifierRateLimitError,
  type ClassificationQuestionInput,
  type TaxonomyClassifier,
} from './types';

export interface BatchedClassificationOptions {
  batchSize?: number;
  maxRetriesPerBatch?: number;
  baseDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface BatchedClassificationOutcome {
  completed: boolean;
  batchesProcessedNow: number;
  batchesDoneTotal: number;
  batchesTotal: number;
  classifiedCount: number;
  suggestionsCreated: number;
  pausedReason: string | null;
  draft: CompactV2ImportPayload;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function computeBackoffMs(attempt: number, baseDelayMs: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null && retryAfterMs > 0) {
    return Math.min(retryAfterMs, 15_000);
  }
  const exp = baseDelayMs * Math.pow(2, attempt);
  const jitter = Math.round(exp * 0.2 * Math.random());
  return Math.min(exp + jitter, 15_000);
}

function normalizeSuggestedTaxonomy(
  rawSubject: string | null | undefined,
  rawPath: string[],
): { subject: string; path: string[] } {
  const splitParts = (rawSubject ?? '')
    .split(/\s*>\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const subject = splitParts[0] || rawPath[0]?.trim() || 'A classificar';
  const candidatePath = [
    ...splitParts.slice(1),
    ...rawPath.map((s) => s.trim()).filter(Boolean),
  ];

  // Remove duplicacao imediata do nome da materia ou segmentos repetidos no inicio do path
  const cleanPath: string[] = [];
  for (const seg of candidatePath) {
    if (cleanPath.length === 0 && seg.toLowerCase() === subject.toLowerCase()) {
      continue;
    }
    if (cleanPath[cleanPath.length - 1]?.toLowerCase() === seg.toLowerCase()) {
      continue;
    }
    cleanPath.push(seg);
  }

  return { subject, path: cleanPath };
}

/**
 * Executa a classificacao taxonomica em lotes com:
 *  - Privacidade estrita: envia apenas { n, s, materials } (nunca u, g ou dados de usuario).
 *  - Integridade textual: nunca modifica enunciados (s) nem materiais (materials).
 *  - Checkpointing por lote: persiste progresso e rascunho no banco a cada lote concluido.
 *  - Retomada exata: pula questoes ja classificadas ou com sugestao PENDING gravada.
 *  - Retry com backoff exponencial + jitter em erros 429/transitorios.
 */
export async function runBatchedClassification(
  db: AppDatabase,
  jobId: string,
  initialDraft: CompactV2ImportPayload,
  classifier: TaxonomyClassifier,
  options?: BatchedClassificationOptions,
): Promise<BatchedClassificationOutcome> {
  const batchSize = Math.max(1, options?.batchSize ?? 15);
  const maxRetries = Math.max(0, options?.maxRetriesPerBatch ?? 2);
  const baseDelayMs = options?.baseDelayMs ?? 150;
  const sleep = options?.sleepFn ?? defaultSleep;
  const usageService = new UsageTelemetryService(db);

  let catalog = await loadCanonicalTaxonomyCatalog(db);
  if (catalog.length === 0) {
    // Bootstrap idempotente: evita enviar catalogo vazio para o Gemini em bancos recem-criados
    await seedCanonicalTaxonomy(db);
    catalog = await loadCanonicalTaxonomyCatalog(db);
  }
  const catalogById = new Map(catalog.map((node) => [node.id, node]));

  const draft: CompactV2ImportPayload = structuredClone(initialDraft);
  const materialById = new Map(draft.materials.map((m) => [m.id, m.content]));

  // Mapeia taxonomias ja presentes no rascunho
  const taxIdByFullPath = new Map<string, string>();
  for (const t of draft.taxonomies) {
    taxIdByFullPath.set(`${t.subject} > ${t.path.join(' > ')}`, t.id);
  }
  let nextTaxSeq = draft.taxonomies.length + 1;

  const ensureDraftTaxonomyId = (
    subject: string,
    path: string[],
    confidence: 'HIGH' | 'MEDIUM' | 'LOW',
  ): string => {
    const key = `${subject} > ${path.join(' > ')}`;
    const existingId = taxIdByFullPath.get(key);
    if (existingId) return existingId;
    const newId = `T${String(nextTaxSeq).padStart(3, '0')}`;
    nextTaxSeq += 1;
    taxIdByFullPath.set(key, newId);
    draft.taxonomies.push({ id: newId, subject, path, confidence });
    return newId;
  };

  // Identifica apenas as questoes pendentes de classificacao (sem q.c preenchido)
  const pendingQuestions = draft.questions.filter((q) => q.c.length === 0);

  const totalBatchesAll = Math.ceil(draft.questions.length / batchSize);
  const alreadyDoneQuestions = draft.questions.length - pendingQuestions.length;
  const completedBatchesBefore = Math.floor(alreadyDoneQuestions / batchSize);

  const pendingBatches: Array<typeof pendingQuestions> = [];
  for (let i = 0; i < pendingQuestions.length; i += batchSize) {
    pendingBatches.push(pendingQuestions.slice(i, i + batchSize));
  }

  let batchesProcessedNow = 0;
  let suggestionsCreated = 0;
  let pausedReason: string | null = null;

  const reviewRequiredSet = new Set<number>(
    (draft.validation?.review_required ?? []).filter((x): x is number => typeof x === 'number'),
  );
  const unresolvedSet = new Set<number>(
    (draft.validation?.unresolved_classifications ?? []).filter(
      (x): x is number => typeof x === 'number',
    ),
  );

  for (const batch of pendingBatches) {
    // Circuit breaker do plano gratuito do Gemini antes de cada lote
    if (classifier.providerName === 'gemini') {
      const quota = await usageService.checkGeminiQuota();
      if (!quota.allowed) {
        pausedReason = quota.reason ?? CIRCUIT_BREAKER_MESSAGE;
        await usageService.recordEvent({
          provider: 'GEMINI',
          operation: 'CLASSIFY_BATCH',
          status: 'BLOCKED_BY_LIMIT',
          metadata: {
            jobId,
            requestsToday: quota.requestsToday,
            tokensToday: quota.tokensToday,
            circuitBreakerPct: quota.circuitBreakerPct,
          },
        });
        break;
      }
    }

    // Payload ESTRITAMENTE higienizado (privacidade obrigatoria!)
    const sanitizedQuestions: ClassificationQuestionInput[] = batch.map((q) => ({
      n: q.n,
      s: q.s,
      materials: q.m
        .map((matId) => materialById.get(matId))
        .filter((content): content is string => Boolean(content)),
    }));

    let batchResult = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const batchStartMs = Date.now();
      try {
        batchResult = await classifier.classifyBatch({
          catalog,
          questions: sanitizedQuestions,
        });
        if (classifier.providerName === 'gemini') {
          await usageService.recordEvent({
            provider: 'GEMINI',
            operation: 'CLASSIFY_BATCH',
            status: 'SUCCESS',
            inputTokens: batchResult.inputTokens ?? null,
            outputTokens: batchResult.outputTokens ?? null,
            durationMs: Date.now() - batchStartMs,
            metadata: { jobId, model: batchResult.model, itemsCount: batch.length },
          });
        }
        break;
      } catch (err) {
        const isRetryable = err instanceof ClassifierRateLimitError;
        if (classifier.providerName === 'gemini') {
          await usageService.recordEvent({
            provider: 'GEMINI',
            operation: 'CLASSIFY_BATCH',
            status: isRetryable && err.statusCode === 429 ? 'RATE_LIMITED' : 'ERROR',
            durationMs: Date.now() - batchStartMs,
            metadata: {
              jobId,
              error: err instanceof Error ? err.message.slice(0, 200) : 'Unknown error',
            },
          });
        }
        if (!isRetryable || attempt >= maxRetries) {
          pausedReason =
            err instanceof Error
              ? err.message
              : 'Classificação pausada por limite de taxa da API.';
          console.error('[classifier] Falha ao classificar lote:', {
            jobId,
            provider: classifier.providerName,
            model: classifier.modelName,
            error: pausedReason,
          });
          break;
        }
        const waitMs = computeBackoffMs(attempt, baseDelayMs, err.retryAfterMs);
        await sleep(waitMs);
      }
    }

    if (!batchResult) {
      break;
    }

    const resultByN = new Map(batchResult.items.map((item) => [item.n, item]));

    for (const q of batch) {
      const item = resultByN.get(q.n);
      if (!item) {
        reviewRequiredSet.add(q.n);
        unresolvedSet.add(q.n);
        continue;
      }

      const matchedNode = item.matched_node_id
        ? catalogById.get(item.matched_node_id)
        : undefined;

      if (matchedNode) {
        const taxId = ensureDraftTaxonomyId(
          matchedNode.subjectName,
          matchedNode.topicPath,
          item.confidence,
        );
        q.c = [taxId];
        unresolvedSet.delete(q.n);
        if (item.confidence === 'LOW') {
          reviewRequiredSet.add(q.n);
        }
      } else {
        // Auto-criacao idempotente no catalogo canonico global:
        // evita pendencias de aprovacao manual e garante zero duplicatas (acento/caixa).
        const { subject: suggestedSubject, path: suggestedPath } = normalizeSuggestedTaxonomy(
          item.suggested_subject,
          item.suggested_path,
        );

        const createdNode = await ensureCanonicalTaxonomyPath(
          db,
          suggestedSubject,
          suggestedPath,
        );
        if (!catalogById.has(createdNode.id)) {
          catalogById.set(createdNode.id, createdNode);
          catalog.push(createdNode);
        }

        const draftTaxId = ensureDraftTaxonomyId(
          createdNode.subjectName,
          createdNode.topicPath,
          item.confidence,
        );
        q.c = [draftTaxId];
        unresolvedSet.delete(q.n);
        if (item.confidence === 'LOW') {
          reviewRequiredSet.add(q.n);
        } else {
          reviewRequiredSet.delete(q.n);
        }
        suggestionsCreated += 1;
      }
    }

    batchesProcessedNow += 1;
    const batchesDoneTotal = completedBatchesBefore + batchesProcessedNow;

    draft.validation = {
      expected_questions: draft.validation?.expected_questions ?? draft.questions.length,
      extracted_questions: draft.questions.length,
      missing_numbers: draft.validation?.missing_numbers ?? [],
      duplicated_numbers: draft.validation?.duplicated_numbers ?? [],
      unresolved_answers: draft.validation?.unresolved_answers ?? [],
      unresolved_classifications: Array.from(unresolvedSet).sort((a, b) => a - b),
      review_required: Array.from(reviewRequiredSet).sort((a, b) => a - b),
    };

    compactV2ImportSchema.parse(draft);

    // Preserva as sub-etapas anteriores (EXTRACT_EXAM, EXTRACT_KEY, EXTRACT_ANSWERS) no checkpoint
    const [currentRow] = await db
      .select({ progressJson: processingJobs.progressJson })
      .from(processingJobs)
      .where(eq(processingJobs.id, jobId))
      .limit(1);
    const prevSteps = currentRow?.progressJson?.steps ?? {};
    const prevCompleted = currentRow?.progressJson?.completedSteps ?? [];
    const batchLabel = `Classificando lote ${batchesDoneTotal} de ${totalBatchesAll} com IA...`;
    const prevClassifySubs = (prevSteps.CLASSIFY?.substeps ?? []).map((s) =>
      s.status === 'RUNNING' ? { ...s, status: 'COMPLETED' as const } : s,
    );
    if (!prevClassifySubs.some((s) => s.label === batchLabel)) {
      prevClassifySubs.push({ label: batchLabel, status: 'RUNNING' });
    }

    // Checkpoint imediato no banco ao final de cada lote concluido
    await db
      .update(processingJobs)
      .set({
        status: 'CLASSIFYING',
        draftPayloadJson: draft as unknown as Record<string, unknown>,
        progressJson: {
          stage: 'CLASSIFYING',
          completedSteps: Array.from(new Set([...prevCompleted, 'CLASSIFYING'])),
          steps: {
            ...prevSteps,
            CLASSIFY: {
              status: 'RUNNING',
              current_detail: batchLabel,
              substeps: prevClassifySubs,
            },
          },
          batchesDone: batchesDoneTotal,
          batchesTotal: totalBatchesAll,
          classifierProvider: classifier.providerName,
          classifierModel: classifier.modelName,
          classifiedCount: draft.questions.filter((q) => q.c.length > 0).length,
          ...(currentRow?.progressJson?.detectedBooklets
            ? { detectedBooklets: currentRow.progressJson.detectedBooklets }
            : {}),
          ...(currentRow?.progressJson?.selectedBooklet
            ? { selectedBooklet: currentRow.progressJson.selectedBooklet }
            : {}),
          message: `Lote ${batchesDoneTotal} de ${totalBatchesAll} classificado.`,
        },
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId));
  }

  const allCompleted = pausedReason === null;
  const batchesDoneTotal = completedBatchesBefore + batchesProcessedNow;
  const classifiedCount = draft.questions.filter((q) => q.c.length > 0).length;

  const [lastRow] = await db
    .select({
      progressJson: processingJobs.progressJson,
      draftPayloadJson: processingJobs.draftPayloadJson,
    })
    .from(processingJobs)
    .where(eq(processingJobs.id, jobId))
    .limit(1);

  // Preserva respostas manuais salvas pelo usuario em paralelo enquanto os lotes rodavam
  const latestDbDraft = lastRow?.draftPayloadJson as CompactV2ImportPayload | null | undefined;
  if (latestDbDraft?.questions?.length) {
    const dbAnswerByQ = new Map(latestDbDraft.questions.map((item) => [item.n, item.u]));
    for (const q of draft.questions) {
      const dbU = dbAnswerByQ.get(q.n);
      if (
        dbU &&
        (dbU.status === 'ANSWERED' || dbU.status === 'BLANK') &&
        q.u.status === 'NOT_PROVIDED'
      ) {
        q.u = dbU;
      }
    }
  }
  const lastSteps = lastRow?.progressJson?.steps ?? {};
  const lastCompleted = lastRow?.progressJson?.completedSteps ?? [];
  const finalClassifySubs = (lastSteps.CLASSIFY?.substeps ?? []).map((s) =>
    s.status === 'RUNNING'
      ? { ...s, status: allCompleted ? ('COMPLETED' as const) : ('FAILED' as const) }
      : s,
  );
  if (suggestionsCreated > 0 && !finalClassifySubs.some((s) => s.label.includes('novos assuntos'))) {
    finalClassifySubs.push({
      label: 'Salvando novos assuntos identificados...',
      status: allCompleted ? 'COMPLETED' : 'FAILED',
    });
  }

  await db
    .update(processingJobs)
    .set({
      status: allCompleted ? 'READY_FOR_REVIEW' : 'CLASSIFYING',
      draftPayloadJson: draft as unknown as Record<string, unknown>,
      errorLog: pausedReason,
      progressJson: {
        stage: allCompleted ? 'READY_FOR_REVIEW' : 'CLASSIFYING',
        completedSteps: Array.from(
          new Set(
            allCompleted
              ? [...lastCompleted, 'CLASSIFYING', 'READY_FOR_REVIEW']
              : [...lastCompleted, 'CLASSIFYING'],
          ),
        ),
        steps: {
          ...lastSteps,
          CLASSIFY: {
            status: allCompleted ? 'COMPLETED' : 'FAILED',
            summary: allCompleted
              ? `${classifiedCount}/${draft.questions.length} questões classificadas`
              : null,
            current_detail: allCompleted ? null : pausedReason,
            substeps: finalClassifySubs,
          },
        },
        batchesDone: batchesDoneTotal,
        batchesTotal: totalBatchesAll,
        classifierProvider: classifier.providerName,
        classifierModel: classifier.modelName,
        classifiedCount,
        classifierError: pausedReason,
        ...(lastRow?.progressJson?.detectedBooklets
          ? { detectedBooklets: lastRow.progressJson.detectedBooklets }
          : {}),
        ...(lastRow?.progressJson?.selectedBooklet
          ? { selectedBooklet: lastRow.progressJson.selectedBooklet }
          : {}),
        message: allCompleted
          ? `Classificação concluída via ${classifier.providerName} (${classifiedCount}/${draft.questions.length} vinculadas ao catálogo).`
          : `Classificação pausada no lote ${batchesDoneTotal}/${totalBatchesAll}: ${pausedReason}`,
      },
      updatedAt: new Date(),
    })
    .where(eq(processingJobs.id, jobId));

  return {
    completed: allCompleted,
    batchesProcessedNow,
    batchesDoneTotal,
    batchesTotal: totalBatchesAll,
    classifiedCount,
    suggestionsCreated,
    pausedReason,
    draft,
  };
}
