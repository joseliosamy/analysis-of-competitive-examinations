import 'server-only';

export type GeminiRetryCallback = (
  attempt: number,
  maxAttempts: number,
  reason: string,
  model: string,
) => void | Promise<void>;

export interface GeminiGenerateResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

export interface CallGeminiWithRetryOptions {
  apiKey: string;
  model: string;
  fallbackModels?: string[];
  payload: Record<string, unknown>;
  operation: string;
  maxRetries?: number;
  baseDelaysMs?: number[];
  onRetry?: GeminiRetryCallback;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface GeminiResilientResult {
  ok: boolean;
  status: number;
  body: GeminiGenerateResponse | null;
  error: string | null;
  errorStatus: 'SUCCESS' | 'RATE_LIMITED' | 'ERROR';
  modelUsed: string;
  fallbackModelUsed: string | null;
  retriesCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  retryAfterMs: number | null;
}

const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const FALLBACK_TRIGGER_STATUSES = new Set([429, 503]);
const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404]);
const MAX_RETRY_AFTER_MS = 12_000;
const DEFAULT_BASE_DELAYS_MS = [2000, 4000, 7000];

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

export function parseRetryAfterHeader(raw: string | null): number | null {
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? Math.min(delta, MAX_RETRY_AFTER_MS) : null;
  }
  return null;
}

function computeDelayWithJitter(baseMs: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null && retryAfterMs > 0) {
    return Math.min(retryAfterMs, MAX_RETRY_AFTER_MS);
  }
  const jitter = 0.85 + Math.random() * 0.3; // +-15%
  return Math.min(Math.round(baseMs * jitter), MAX_RETRY_AFTER_MS);
}

/**
 * Resolve a lista de modelos de fallback ativos do plano gratuito a partir de GEMINI_FALLBACK_MODELS.
 * Nunca inclui o proprio modelo principal nem duplica entradas.
 */
export function resolveGeminiFallbackModels(
  primaryModel: string,
  source: Record<string, string | undefined> = process.env,
): string[] {
  const normalizedPrimary = primaryModel.trim();
  const envRaw = source.GEMINI_FALLBACK_MODELS?.trim();
  let candidates: string[];
  if (envRaw) {
    candidates = envRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (normalizedPrimary === 'gemini-3.5-flash-lite') {
    candidates = ['gemini-2.5-flash-lite', 'gemini-3-flash-preview'];
  } else if (normalizedPrimary.includes('flash-lite')) {
    candidates = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
  } else {
    candidates = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
  }

  const seen = new Set<string>([normalizedPrimary]);
  const out: string[] = [];
  for (const c of candidates) {
    if (!seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  }
  return out;
}

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const name = err.name.toLowerCase();
  const msg = err.message.toLowerCase();
  if (name === 'aborterror' || name === 'timeouterror') return true;
  return (
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('socket hang up')
  );
}

/**
 * Cliente resiliente centralizado para chamadas à API Gemini:
 * - Retry automático com backoff exponencial + jitter para HTTP 503, 429, 500, 502, 504 e erros de rede.
 * - Não faz retry em 400, 401, 403, 404, RECITATION ou BLOCKED_BY_LIMIT.
 * - Fallback automático para modelos secundários gratuitos caso o principal esgote com 503/429.
 */
export async function callGeminiWithRetry(
  options: CallGeminiWithRetryOptions,
): Promise<GeminiResilientResult> {
  const fetchImpl = options.fetchFn ?? fetch;
  const sleep = options.sleepFn ?? defaultSleep;
  const baseDelays = options.baseDelaysMs ?? DEFAULT_BASE_DELAYS_MS;
  const maxPrimaryAttempts = Math.max(1, options.maxRetries ?? 4);

  const primaryModel = options.model.trim();
  const fallbackList =
    options.fallbackModels !== undefined
      ? options.fallbackModels.filter((m) => m.trim() && m.trim() !== primaryModel)
      : resolveGeminiFallbackModels(primaryModel);

  const modelChain = [primaryModel, ...fallbackList];

  let totalRetries = 0;
  let lastStatus = 0;
  let lastError: string | null = null;
  let lastRetryAfterMs: number | null = null;

  for (let modelIdx = 0; modelIdx < modelChain.length; modelIdx += 1) {
    const currentModel = modelChain[modelIdx]!;
    const isFallback = modelIdx > 0;
    const attemptsForModel = isFallback ? Math.min(2, maxPrimaryAttempts) : maxPrimaryAttempts;
    let shouldTryFallback = false;

    for (let attempt = 1; attempt <= attemptsForModel; attempt += 1) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(currentModel)}:generateContent`;

      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': options.apiKey,
          },
          body: JSON.stringify(options.payload),
        });

        lastStatus = response.status;

        if (response.ok) {
          const body = (await response.json()) as GeminiGenerateResponse;
          const inputTokens =
            typeof body.usageMetadata?.promptTokenCount === 'number'
              ? body.usageMetadata.promptTokenCount
              : null;
          const outputTokens =
            typeof body.usageMetadata?.candidatesTokenCount === 'number'
              ? body.usageMetadata.candidatesTokenCount
              : null;

          return {
            ok: true,
            status: response.status,
            body,
            error: null,
            errorStatus: 'SUCCESS',
            modelUsed: currentModel,
            fallbackModelUsed: isFallback ? currentModel : null,
            retriesCount: totalRetries,
            inputTokens,
            outputTokens,
            retryAfterMs: null,
          };
        }

        const errText = await response.text().catch(() => '');
        lastError = `Gemini ${options.operation} HTTP ${response.status} (modelo=${currentModel}): ${errText.slice(0, 200)}`;
        lastRetryAfterMs = parseRetryAfterHeader(response.headers.get('retry-after'));

        // Se um modelo de fallback retornar 404 (modelo descontinuado/indisponivel na conta),
        // pula imediatamente para o proximo fallback da cadeia em vez de abortar tudo.
        if (isFallback && response.status === 404) {
          shouldTryFallback = true;
          break;
        }

        // Nunca faz retry em erros definitivos (400, 401, 403, 404 no modelo principal)
        if (NON_RETRYABLE_HTTP_STATUSES.has(response.status)) {
          return {
            ok: false,
            status: response.status,
            body: null,
            error: lastError,
            errorStatus: 'ERROR',
            modelUsed: currentModel,
            fallbackModelUsed: isFallback ? currentModel : null,
            retriesCount: totalRetries,
            inputTokens: null,
            outputTokens: null,
            retryAfterMs: null,
          };
        }

        const canRetry = RETRYABLE_HTTP_STATUSES.has(response.status);
        if (!canRetry) {
          return {
            ok: false,
            status: response.status,
            body: null,
            error: lastError,
            errorStatus: 'ERROR',
            modelUsed: currentModel,
            fallbackModelUsed: isFallback ? currentModel : null,
            retriesCount: totalRetries,
            inputTokens: null,
            outputTokens: null,
            retryAfterMs: null,
          };
        }

        if (attempt < attemptsForModel) {
          totalRetries += 1;
          const nextAttempt = attempt + 1;
          const reason = `IA temporariamente ocupada (${response.status}) — tentando novamente (${nextAttempt}/${attemptsForModel})...`;
          await options.onRetry?.(nextAttempt, attemptsForModel, reason, currentModel);
          const delayMs = computeDelayWithJitter(
            baseDelays[Math.min(attempt - 1, baseDelays.length - 1)] ?? 5000,
            lastRetryAfterMs,
          );
          await sleep(delayMs);
          continue;
        }

        if (FALLBACK_TRIGGER_STATUSES.has(response.status)) {
          shouldTryFallback = true;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastStatus = 0;
        lastError = `Gemini ${options.operation} erro de rede (modelo=${currentModel}): ${msg.slice(0, 200)}`;
        if (isTransientNetworkError(err) && attempt < attemptsForModel) {
          totalRetries += 1;
          const nextAttempt = attempt + 1;
          const reason = `Instabilidade de conexão com a IA — tentando novamente (${nextAttempt}/${attemptsForModel})...`;
          await options.onRetry?.(nextAttempt, attemptsForModel, reason, currentModel);
          const delayMs = computeDelayWithJitter(
            baseDelays[Math.min(attempt - 1, baseDelays.length - 1)] ?? 5000,
            null,
          );
          await sleep(delayMs);
          continue;
        }
        shouldTryFallback = isTransientNetworkError(err);
      }
    }

    if (shouldTryFallback && modelIdx + 1 < modelChain.length) {
      const nextModel = modelChain[modelIdx + 1]!;
      totalRetries += 1;
      await options.onRetry?.(
        1,
        2,
        `Alternando para modelo reserva (${nextModel})...`,
        nextModel,
      );
      continue;
    }

    break;
  }

  return {
    ok: false,
    status: lastStatus,
    body: null,
    error: lastError ?? `Falha ao chamar Gemini (${options.operation}).`,
    errorStatus: lastStatus === 429 ? 'RATE_LIMITED' : 'ERROR',
    modelUsed: primaryModel,
    fallbackModelUsed: null,
    retriesCount: totalRetries,
    inputTokens: null,
    outputTokens: null,
    retryAfterMs: lastRetryAfterMs,
  };
}
