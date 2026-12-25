import 'server-only';
import { eq } from 'drizzle-orm';
import {
  compactV2ImportSchema,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import type { AppDatabase } from '@/server/db';
import { UsageTelemetryService } from '@/modules/usage/service';
import { CIRCUIT_BREAKER_MESSAGE } from '@/modules/usage/types';
import { processingJobs, taxonomySuggestions } from '@/server/db/schema';
import {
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

  // Carrega sugestoes ja gravadas para este job (garante retomada exata sem duplicar)
  const existingSuggestions = await db
    .select({ questionNumber: taxonomySuggestions.questionNumber })
    .from(taxonomySuggestions)
    .where(eq(taxonomySuggestions.jobId, jobId));
  const suggestedQuestionNumbers = new Set(existingSuggestions.map((s) => s.questionNumber));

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

  // Identifica apenas as questoes pendentes de classificacao
  const pendingQuestions = draft.questions.filter(
    (q) => q.c.length === 0 && !suggestedQuestionNumbers.has(q.n),
  );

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
        // Nao polui o catalogo canonico global: grava em taxonomy_suggestions como PENDING para o /admin,
        // MAS aplica a sugestao na prova do usuario (draft.taxonomies + q.c) para nenhuma questao ficar sem materia.
        const { subject: suggestedSubject, path: suggestedPath } = normalizeSuggestedTaxonomy(
          item.suggested_subject,
          item.suggested_path,
        );

        await db.insert(taxonomySuggestions).values({
          jobId,
          questionNumber: q.n,
          suggestedSubject,
          suggestedPathJson: suggestedPath,
          confidence: item.confidence,
          status: 'PENDING',
        });
        suggestedQuestionNumbers.add(q.n);
        suggestionsCreated += 1;

        const draftTaxId = ensureDraftTaxonomyId(
          suggestedSubject,
          suggestedPath,
          item.confidence,
        );
        q.c = [draftTaxId];
        unresolvedSet.delete(q.n);
        // Mantem em review_required para o usuario conferir, mas ja aparece em Por Materia e Assunto.
        reviewRequiredSet.add(q.n);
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

    // Checkpoint imediato no banco ao final de cada lote concluido
    await db
      .update(processingJobs)
      .set({
        status: 'CLASSIFYING',
        draftPayloadJson: draft as unknown as Record<string, unknown>,
        progressJson: {
          stage: 'CLASSIFYING',
          completedSteps: ['CLASSIFYING'],
          batchesDone: batchesDoneTotal,
          batchesTotal: totalBatchesAll,
          classifierProvider: classifier.providerName,
          classifierModel: classifier.modelName,
          classifiedCount: draft.questions.filter((q) => q.c.length > 0).length,
          message: `Lote ${batchesDoneTotal} de ${totalBatchesAll} classificado.`,
        },
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId));
  }

  const allCompleted = pausedReason === null;
  const batchesDoneTotal = completedBatchesBefore + batchesProcessedNow;
  const classifiedCount = draft.questions.filter((q) => q.c.length > 0).length;

  await db
    .update(processingJobs)
    .set({
      status: allCompleted ? 'READY_FOR_REVIEW' : 'CLASSIFYING',
      draftPayloadJson: draft as unknown as Record<string, unknown>,
      errorLog: pausedReason,
      progressJson: {
        stage: allCompleted ? 'READY_FOR_REVIEW' : 'CLASSIFYING',
        completedSteps: allCompleted ? ['CLASSIFYING', 'READY_FOR_REVIEW'] : ['CLASSIFYING'],
        batchesDone: batchesDoneTotal,
        batchesTotal: totalBatchesAll,
        classifierProvider: classifier.providerName,
        classifierModel: classifier.modelName,
        classifiedCount,
        classifierError: pausedReason,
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
