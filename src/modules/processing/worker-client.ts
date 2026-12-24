import 'server-only';
import { parseServerEnv } from '@/server/env';

export type BoardHint = 'AUTO' | 'CEBRASPE' | 'FGV' | 'FCC' | 'VUNESP';

export interface WorkerExamResponse {
  ok: boolean;
  board?: string;
  evaluation_mode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | string;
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
    options?: { boardHint?: BoardHint },
  ): Promise<WorkerExamResponse>;
  extractKey(
    pdfBytes: Buffer,
    fileName: string,
    options?: { boardHint?: BoardHint; versionType?: 'FINAL' | 'PROVISIONAL' },
  ): Promise<WorkerKeyResponse>;
  extractOmr(
    imageBytes: Buffer,
    fileName: string,
    mimeType: string,
    options?: { boardHint?: BoardHint; evaluationMode?: string },
  ): Promise<WorkerOmrResponse>;
}

export function createExtractorWorkerClient(
  source: Record<string, string | undefined> = process.env,
): ExtractorWorkerClient {
  const env = parseServerEnv(source);
  const baseUrl = (env.EXTRACTOR_WORKER_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
  const secret = env.EXTRACTOR_WORKER_SECRET ?? '';

  const authHeaders: Record<string, string> = secret ? { 'X-Worker-Secret': secret } : {};

  async function postMultipart<T>(
    endpoint: string,
    bytes: Buffer,
    fileName: string,
    mimeType: string,
  ): Promise<T> {
    const form = new FormData();
    const uint8 = new Uint8Array(bytes);
    form.append('file', new Blob([uint8], { type: mimeType }), fileName);

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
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
      const qs = params.toString();
      return postMultipart<WorkerExamResponse>(
        qs ? `/extract/exam?${qs}` : '/extract/exam',
        pdfBytes,
        fileName,
        'application/pdf',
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
      const qs = params.toString();
      return postMultipart<WorkerKeyResponse>(
        qs ? `/extract/key?${qs}` : '/extract/key',
        pdfBytes,
        fileName,
        'application/pdf',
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
