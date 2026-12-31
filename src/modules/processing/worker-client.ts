import 'server-only';
import type { ExtractionDiagnosticsJson, GapWindowJson } from '@/server/db/schema/processing';
import { parseServerEnv } from '@/server/env';

export type BoardHint = 'AUTO' | 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP';

export type ExtractionDiagnosticsDto = ExtractionDiagnosticsJson;

export class WorkerExtractionError extends Error {
  readonly diagnostics: ExtractionDiagnosticsDto | null;
  readonly statusCode: number;

  constructor(
    message: string,
    options?: { diagnostics?: ExtractionDiagnosticsDto | null; statusCode?: number },
  ) {
    super(message);
    this.name = 'WorkerExtractionError';
    this.diagnostics = options?.diagnostics ?? null;
    this.statusCode = options?.statusCode ?? 422;
  }
}

export interface WorkerOcrProgress {
  status: string;
  page: number;
  totalPages: number;
  message: string;
}

export interface WorkerExtractedMetadata {
  banca?: string | null;
  banca_id?: string | null;
  orgao?: string | null;
  cargo?: string | null;
  ano?: number | null;
  caderno?: string | null;
  titulo?: string | null;
  expected_questions_from_cover?: number | null;
  weight_rules?: Array<{ from: number; to: number; weight: number; label?: string }> | null;
  scoring_rule?: {
    correct?: number | null;
    wrong?: number | null;
    blank?: number | null;
    void_policy?: string | null;
    allow_negative?: boolean | null;
    evidence?: string | null;
  } | null;
}

export interface WorkerExamResponse {
  ok: boolean;
  board?: string;
  evaluation_mode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | string;
  ocr_applied?: boolean;
  ocr_provider?: string | null;
  ocr_fallback_used?: string | null;
  ocr_pages_used?: number;
  ocr_requests_used?: number;
  metadata?: WorkerExtractedMetadata | null;
  expected_questions_from_cover?: number | null;
  context_snippets?: Array<{ missing: number; after_question: number; excerpt: string }>;
  gap_windows?: GapWindowJson[];
  diagnostics?: Record<string, unknown>;
  questions: Array<{
    n: number;
    t?: string;
    s: string;
    a?: Array<[string, string | null]> | null;
    p: number[];
    m: string[];
  }>;
  materials: Array<{
    id: string;
    type: string;
    content: string;
    document_ref: string;
    pages: number[];
  }>;
  missing_numbers: number[];
  duplicated_numbers: number[];
  review_required?: number[];
  warnings: string[];
}

export interface WorkerKeyResponse {
  ok: boolean;
  board?: string;
  evaluation_mode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | string;
  ocr_applied?: boolean;
  ocr_provider?: string | null;
  ocr_pages_used?: number;
  ocr_requests_used?: number;
  raw_clean_text?: string | null;
  detected_booklets?: Record<string, Array<{ n: number; answer: string }>> | null;
  selected_booklet?: string | null;
  diagnostics?: Record<string, unknown>;
  version_type: 'PROVISIONAL' | 'FINAL';
  items: Array<{ n: number; status: string; value: string | null }>;
  void_numbers: number[];
  warnings: string[];
}

export interface WorkerOmrResponse {
  ok: boolean;
  omr_failed: boolean;
  reason: string | null;
  ocr_applied?: boolean;
  ocr_provider?: string | null;
  ocr_pages_used?: number;
  ocr_requests_used?: number;
  ocr_text?: string | null;
  ocr_error?: string | null;
  items: Array<{
    n: number;
    status: 'ANSWERED' | 'BLANK' | 'UNREADABLE';
    value: 'TRUE' | 'FALSE' | string | null;
    confidence: number;
    highlight_check: string | null;
  }>;
  crops: Array<{
    questionNumber: number;
    reason: 'UNREADABLE' | 'DIVERGENT' | 'DOUBLE_MARK';
    confidence?: number | null;
    highlightCheck?: string | null;
  }>;
}

export interface ExtractorWorkerClient {
  extractExam(
    pdfBytes: Buffer,
    fileName: string,
    options?: {
      boardHint?: BoardHint;
      asyncMode?: boolean;
      allowOcr?: boolean;
      onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>;
    },
  ): Promise<WorkerExamResponse>;
  extractKey(
    pdfBytes: Buffer,
    fileName: string,
    options?: {
      boardHint?: BoardHint;
      versionType?: 'FINAL' | 'PROVISIONAL';
      preferredBooklet?: string | null;
      asyncMode?: boolean;
      allowOcr?: boolean;
      onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>;
    },
  ): Promise<WorkerKeyResponse>;
  extractOmr(
    imageBytes: Buffer,
    fileName: string,
    mimeType: string,
    options?: { boardHint?: BoardHint; evaluationMode?: string; allowOcr?: boolean },
  ): Promise<WorkerOmrResponse>;
}

interface WorkerTaskStatusResponse<T> {
  ok: boolean;
  task_id: string;
  status: 'QUEUED' | 'EXTRACTING' | 'RUNNING_OCR' | 'COMPLETED' | 'FAILED' | string;
  page?: number;
  total_pages?: number;
  ocr_applied?: boolean;
  message?: string;
  result?: T | null;
  error?: string | null;
  diagnostics?: ExtractionDiagnosticsDto | null;
}

function parseDiagnostics(raw: unknown): ExtractionDiagnosticsDto | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.stage !== 'string' || typeof obj.reason !== 'string') return null;
  return {
    stage: obj.stage,
    ocr_applied: Boolean(obj.ocr_applied),
    ocr_provider: typeof obj.ocr_provider === 'string' ? obj.ocr_provider : null,
    ocr_fallback_used: typeof obj.ocr_fallback_used === 'string' ? obj.ocr_fallback_used : null,
    pages_total: Number(obj.pages_total ?? 0),
    chars_before_ocr: Number(obj.chars_before_ocr ?? 0),
    chars_after_ocr: Number(obj.chars_after_ocr ?? 0),
    detected_board: typeof obj.detected_board === 'string' ? obj.detected_board : 'UNKNOWN',
    chunks_summary: typeof obj.chunks_summary === 'string' ? obj.chunks_summary : 'N/A',
    text_sample: typeof obj.text_sample === 'string' ? obj.text_sample : '',
    reason: obj.reason,
  };
}

export function createExtractorWorkerClient(
  source: Record<string, string | undefined> = process.env,
  clientOptions?: { pollIntervalMs?: number; maxPollAttempts?: number },
): ExtractorWorkerClient {
  const env = parseServerEnv(source);
  const baseUrl = (env.EXTRACTOR_WORKER_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
  const secret = env.EXTRACTOR_WORKER_SECRET ?? '';
  const pollIntervalMs = clientOptions?.pollIntervalMs ?? 250;
  const maxPollAttempts = clientOptions?.maxPollAttempts ?? 400;

  const authHeaders: Record<string, string> = secret ? { 'X-Worker-Secret': secret } : {};

  async function pollTask<T>(
    taskId: string,
    onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>,
  ): Promise<T> {
    for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
      if (attempt > 0 && pollIntervalMs > 0) {
        const delay = Math.min(800, Math.round(pollIntervalMs * (attempt <= 4 ? 1 : 1.5)));
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      const res = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
        method: 'GET',
        headers: authHeaders,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Worker Python respondeu ${res.status} ao consultar tarefa ${taskId}: ${text}`);
      }
      const data = (await res.json()) as WorkerTaskStatusResponse<T>;
      if (onProgress && data.status !== 'COMPLETED' && data.status !== 'FAILED') {
        await onProgress({
          status: data.status,
          page: Number(data.page ?? 0),
          totalPages: Number(data.total_pages ?? 0),
          message: data.message ?? '',
        });
      }
      if (data.status === 'COMPLETED' && data.result) {
        return data.result;
      }
      if (data.status === 'FAILED') {
        const diag = parseDiagnostics(data.diagnostics);
        throw new WorkerExtractionError(
          data.error || data.message || 'Falha no processamento assíncrono do PDF.',
          { diagnostics: diag, statusCode: 422 },
        );
      }
    }
    throw new Error('Tempo limite excedido aguardando OCR/extração no worker Python.');
  }

  async function postMultipart<T>(
    endpoint: string,
    bytes: Buffer,
    fileName: string,
    mimeType: string,
    onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>,
  ): Promise<T> {
    const form = new FormData();
    const uint8 = new Uint8Array(bytes);
    form.append('file', new Blob([uint8], { type: mimeType }), fileName);

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
    if (res.status === 202) {
      const accepted = (await res.json()) as { task_id?: string };
      if (!accepted.task_id) {
        throw new Error(`Worker Python retornou 202 sem task_id em ${endpoint}.`);
      }
      return pollTask<T>(accepted.task_id, onProgress);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let detail = text;
      let diag: ExtractionDiagnosticsDto | null = null;
      try {
        const parsed = JSON.parse(text) as { detail?: unknown; diagnostics?: unknown };
        if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
          detail = parsed.detail;
        }
        diag = parseDiagnostics(parsed.diagnostics);
      } catch {
        // mantem texto bruto
      }
      throw new WorkerExtractionError(
        `Worker Python respondeu ${res.status} em ${endpoint}: ${detail}`,
        { diagnostics: diag, statusCode: res.status },
      );
    }
    return (await res.json()) as T;
  }

  return {
    extractExam: (pdfBytes, fileName, options) => {
      const params = new URLSearchParams();
      if (options?.boardHint && options.boardHint !== 'AUTO') {
        params.set('board_hint', options.boardHint);
      }
      if (options?.asyncMode) {
        params.set('async', 'true');
      }
      if (options?.allowOcr === false) {
        params.set('allow_ocr', 'false');
      }
      const qs = params.toString();
      return postMultipart<WorkerExamResponse>(
        qs ? `/extract/exam?${qs}` : '/extract/exam',
        pdfBytes,
        fileName,
        'application/pdf',
        options?.onProgress,
      );
    },
    extractKey: (pdfBytes, fileName, options) => {
      const params = new URLSearchParams();
      if (options?.boardHint && options.boardHint !== 'AUTO') {
        params.set('board_hint', options.boardHint);
      }
      if (options?.versionType) {
        params.set('version_type', options.versionType);
      }
      if (options?.preferredBooklet?.trim()) {
        params.set('preferred_booklet', options.preferredBooklet.trim());
      }
      if (options?.asyncMode) {
        params.set('async', 'true');
      }
      if (options?.allowOcr === false) {
        params.set('allow_ocr', 'false');
      }
      const qs = params.toString();
      return postMultipart<WorkerKeyResponse>(
        qs ? `/extract/key?${qs}` : '/extract/key',
        pdfBytes,
        fileName,
        'application/pdf',
        options?.onProgress,
      );
    },
    extractOmr: async (imageBytes, fileName, mimeType, options) => {
      try {
        const params = new URLSearchParams();
        if (options?.boardHint && options.boardHint !== 'AUTO') {
          params.set('board_hint', options.boardHint);
        }
        if (options?.evaluationMode) {
          params.set('evaluation_mode', options.evaluationMode);
        }
        if (options?.allowOcr === false) {
          params.set('allow_ocr', 'false');
        }
        const qs = params.toString();
        return await postMultipart<WorkerOmrResponse>(
          qs ? `/extract/omr?${qs}` : '/extract/omr',
          imageBytes,
          fileName,
          mimeType,
        );
      } catch (err) {
        return {
          ok: false,
          omr_failed: true,
          reason: err instanceof Error ? err.message : 'Falha ao conectar ao leitor OMR.',
          items: [],
          crops: [],
        };
      }
    },
  };
}
