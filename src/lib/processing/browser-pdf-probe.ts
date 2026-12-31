'use client';

export interface BrowserPdfProbeResult {
  sha256: string;
  questionCount: number | null;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' | null;
  board: string | null;
  bookletCode: string | null;
  title: string | null;
  looksDigital: boolean;
  timedOut: boolean;
  handoffReason: string | null;
  durationMs: number;
}

function bytesToHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Calcula SHA-256 no navegador via Web Crypto API (tipicamente < 30ms para PDFs de ate 20MB).
 */
export async function computeFileSha256InBrowser(file: File): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return bytesToHex(digest);
  } catch {
    return null;
  }
}

const WORKER_SCRIPT = `
self.onmessage = function (ev) {
  var start = Date.now();
  try {
    var bytes = new Uint8Array(ev.data.buffer);
    // Leitura rapida dos primeiros 512 KB de texto bruto de strings PDF sem bloquear a UI
    var limit = Math.min(bytes.length, 524288);
    var decoder = new TextDecoder('latin1');
    var raw = decoder.decode(bytes.subarray(0, limit));

    // Extrai strings literais entre parenteses de streams nao-comprimidos e metadados
    var parts = [];
    var re = /\\(([^()\\\\]{3,200})\\)/g;
    var m;
    while ((m = re.exec(raw)) !== null && parts.length < 400) {
      parts.push(m[1]);
    }
    var sample = parts.join(' ');
    var upper = sample.toUpperCase();

    var board = null;
    if (/\\b(?:CEBRASPE|CESPE)\\b/.test(upper)) board = 'CEBRASPE';
    else if (/\\b(?:FGV|GET[UÚ]LIO\\s+VARGAS)\\b/.test(upper)) board = 'FGV';
    else if (/\\b(?:FCC|CARLOS\\s+CHAGAS)\\b/.test(upper)) board = 'FCC';
    else if (/\\bVUNESP\\b/.test(upper)) board = 'VUNESP';

    var evaluationMode = null;
    if (board === 'CEBRASPE' || (/CERTO/.test(upper) && /ERRADO/.test(upper) && /JULGUE/.test(upper))) {
      evaluationMode = 'TRUE_FALSE';
    } else if (board === 'FGV' || board === 'FCC' || board === 'VUNESP') {
      evaluationMode = 'SINGLE_CHOICE';
    }

    var questionCount = null;
    var qMatch = sample.match(/(?:cont[eé]m|composta\\s+(?:de|por)|total\\s+de|s[aã]o)\\s+(\\d{1,3})\\s*(?:\\([^)]+\\)\\s*)?(?:quest[oõ]es|itens)/i)
      || sample.match(/(?:quest[oõ]es|itens)\\s+de\\s+0?1\\s+(?:a|at[eé]|[aà])\\s+(\\d{1,3})/i);
    if (qMatch) {
      var parsed = parseInt(qMatch[1], 10);
      if (parsed >= 2 && parsed <= 300) questionCount = parsed;
    }

    var bookletCode = null;
    var bMatch = sample.match(/\\b(?:PROVA|TIPO|CADERNO)\\s+(BRANCA|AMARELA|AZUL|ROSA|VERDE|CINZA|LARANJA|ALGA|[A-Z0-9]{1,6})\\b/i);
    if (bMatch) bookletCode = bMatch[0];

    var looksDigital = sample.length >= 60;
    self.postMessage({
      ok: true,
      board: board,
      evaluationMode: evaluationMode,
      questionCount: questionCount,
      bookletCode: bookletCode,
      looksDigital: looksDigital,
      durationMs: Date.now() - start
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: String(err && err.message ? err.message : err),
      durationMs: Date.now() - start
    });
  }
};
`;

/**
 * Executa sondagem rapida fora da thread principal (Web Worker) com limite rigido de tempo.
 * Em aparelhos lentos ou PDFs comprimidos/escaneados, devolve handoffReason para o servidor assumir
 * com o mesmo jobId (Decisoes 16, 17 e 18).
 */
export async function probePdfInBrowserWorker(
  file: File,
  options?: { timeoutMs?: number },
): Promise<BrowserPdfProbeResult> {
  const startedAt = performance.now();
  const isLowEndDevice =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency <= 4;
  const timeoutMs = options?.timeoutMs ?? (isLowEndDevice ? 1500 : 2500);

  const sha256 = (await computeFileSha256InBrowser(file)) ?? '';

  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return {
      sha256,
      questionCount: null,
      evaluationMode: null,
      board: null,
      bookletCode: null,
      title: null,
      looksDigital: false,
      timedOut: false,
      handoffReason: 'Leitura detalhada executada no servidor.',
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  let buffer: ArrayBuffer;
  try {
    // Le apenas os primeiros 512 KB para sondagem instantanea sem pressionar memoria em celulares
    buffer = await file.slice(0, Math.min(file.size, 524_288)).arrayBuffer();
  } catch {
    return {
      sha256,
      questionCount: null,
      evaluationMode: null,
      board: null,
      bookletCode: null,
      title: null,
      looksDigital: false,
      timedOut: false,
      handoffReason: 'Não foi possível ler o arquivo no aparelho; transferido ao servidor.',
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  return new Promise<BrowserPdfProbeResult>((resolve) => {
    let settled = false;
    let workerUrl: string | null = null;
    let worker: Worker | null = null;

    const cleanup = () => {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      if (workerUrl) {
        URL.revokeObjectURL(workerUrl);
        workerUrl = null;
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        sha256,
        questionCount: null,
        evaluationMode: null,
        board: null,
        bookletCode: null,
        title: null,
        looksDigital: false,
        timedOut: true,
        handoffReason:
          'O aparelho demorou na leitura inicial; o processamento foi transferido automaticamente para o servidor.',
        durationMs: Math.round(performance.now() - startedAt),
      });
    }, timeoutMs);

    try {
      const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);

      worker.onmessage = (ev: MessageEvent<{
        ok: boolean;
        board?: string | null;
        evaluationMode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | null;
        questionCount?: number | null;
        bookletCode?: string | null;
        looksDigital?: boolean;
        error?: string;
      }>) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanup();

        const data = ev.data;
        if (!data?.ok) {
          resolve({
            sha256,
            questionCount: null,
            evaluationMode: null,
            board: null,
            bookletCode: null,
            title: null,
            looksDigital: false,
            timedOut: false,
            handoffReason: 'Extração completa transferida para o servidor.',
            durationMs: Math.round(performance.now() - startedAt),
          });
          return;
        }

        resolve({
          sha256,
          questionCount: data.questionCount ?? null,
          evaluationMode: data.evaluationMode ?? null,
          board: data.board ?? null,
          bookletCode: data.bookletCode ?? null,
          title: null,
          looksDigital: Boolean(data.looksDigital),
          timedOut: false,
          handoffReason: data.questionCount ? null : 'Extração completa em andamento no servidor.',
          durationMs: Math.round(performance.now() - startedAt),
        });
      };

      worker.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve({
          sha256,
          questionCount: null,
          evaluationMode: null,
          board: null,
          bookletCode: null,
          title: null,
          looksDigital: false,
          timedOut: false,
          handoffReason: 'Worker indisponível no navegador; transferido para o servidor.',
          durationMs: Math.round(performance.now() - startedAt),
        });
      };

      worker.postMessage({ buffer }, [buffer]);
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve({
          sha256,
          questionCount: null,
          evaluationMode: null,
          board: null,
          bookletCode: null,
          title: null,
          looksDigital: false,
          timedOut: false,
          handoffReason: 'Extração completa transferida para o servidor.',
          durationMs: Math.round(performance.now() - startedAt),
        });
      }
    }
  });
}
