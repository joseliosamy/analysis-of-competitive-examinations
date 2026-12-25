import 'server-only';
import { parseServerEnv } from '@/server/env';

export type BoardHint = 'AUTO' | 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP';

export interface WorkerOcrProgress {
  status: string;
  page: number;
  totalPages: number;
  message: string;
}

export interface WorkerExamResponse {
  ok: boolean;
  board?: string;
  evaluation_mode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | string;
  ocr_applied?: boolean;
  ocr_provider?: string | null;
  ocr_pages_used?: number;
  ocr_requests_used?: number;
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
  version_type: 'PROVISIONAL' | 'FINAL';
  items: Array<{ n: number; status: string; value: string | null }>;
  void_numbers: number[];
  warnings: string[];
}

export interface WorkerOmrResponse {
  ok: boolean;
  omr_failed: boolean;
  reason: string | null;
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
      asyncMode?: boolean;
      allowOcr?: boolean;
      onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>;
    },
  ): Promise<WorkerKeyResponse>;
  extractOmr(
    imageBytes: Buffer,
    fileName: string,
    mimeType: string,
    options?: { boardHint?: BoardHint; evaluationMode?: string },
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
}

export function createExtractorWorkerClient(
  source: Record<string, string | undefined> = process.env,
  clientOptions?: { pollIntervalMs?: number; maxPollAttempts?: number },
): ExtractorWorkerClient {
  const env = parseServerEnv(source);
  const baseUrl = (env.EXTRACTOR_WORKER_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
  const secret = env.EXTRACTOR_WORKER_SECRET ?? '';
  const pollIntervalMs = clientOptions?.pollIntervalMs ?? 2000;
  const maxPollAttempts = clientOptions?.maxPollAttempts ?? 150;

  const authHeaders: Record<string, string> = secret ? { 'X-Worker-Secret': secret } : {};

  async function pollTask<T>(
    taskId: string,
    onProgress?: (progress: WorkerOcrProgress) => void | Promise<void>,
  ): Promise<T> {
    for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
      if (attempt > 0 && pollIntervalMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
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
        throw new Error(data.error || data.message || 'Falha no processamento assíncrono do PDF.');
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
      throw new Error(`Worker Python respondeu ${res.status} em ${endpoint}: ${text}`);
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
