import 'server-only';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getEnvDiagnostics } from './env';
import { localReadingSchema, type LocalReading } from '@/modules/processing/parallel-score';
import catalog from '../../services/extractor/verified_pairs.json';

export const localSheetReadingSchema = z.object({
  marks: z.string().regex(/^[ABCDE?!-]{1,300}$/),
  uncertain: z.array(z.number().int().positive()),
  doubleMarks: z.array(z.number().int().positive()),
  deskewAngle: z.number(),
  blurScore: z.number().nonnegative(),
  blurred: z.boolean(),
  structureKnown: z.boolean(),
  safeSeparation: z.boolean(),
  auditCropReady: z.boolean(),
  externalMode: z.string(),
  externalCallsUsed: z.number().int().nonnegative(),
  readMs: z.number().nonnegative(),
});

export type LocalSheetReading = z.infer<typeof localSheetReadingSchema>;

export function isLocalReaderEnabled() {
  const env = getEnvDiagnostics();
  return env.nodeEnv === 'development' && env.databaseDriver === 'pglite_local';
}

export class LocalDocumentError extends Error {}

export class AmbiguousVersionDocumentError extends LocalDocumentError {
  constructor(
    message: string,
    readonly versions: string[],
  ) {
    super(message);
    this.name = 'AmbiguousVersionDocumentError';
  }
}

// Contains only immutable public PDFs' extracted keys and public exam buffers. Never cache candidate marks.
// Anchored on globalThis so /api/processing-jobs/parallel and /api/processing-jobs/parallel/commit
// always share the same in-process public cache across Next.js route bundles and HMR.
const MAX_CACHE_ENTRIES = 64;
type ParallelReaderGlobalState = {
  pending: Map<string, Promise<LocalReading>>;
  byPairId: Map<string, string>;
  publicExamBytesByPairId: Map<string, Buffer>;
};
const globalForParallelReader = globalThis as unknown as {
  __concursoParallelReaderState?: ParallelReaderGlobalState;
};
const cacheState: ParallelReaderGlobalState =
  globalForParallelReader.__concursoParallelReaderState ??
  (globalForParallelReader.__concursoParallelReaderState = {
    pending: new Map<string, Promise<LocalReading>>(),
    byPairId: new Map<string, string>(),
    publicExamBytesByPairId: new Map<string, Buffer>(),
  });
const pending = cacheState.pending;
const byPairId = cacheState.byPairId;
const publicExamBytesByPairId = cacheState.publicExamBytesByPairId;

export function clearLocalReadingCache() {
  pending.clear();
  byPairId.clear();
  publicExamBytesByPairId.clear();
}

export function evictLocalReading(pairId: string) {
  const cacheKey = byPairId.get(pairId);
  if (cacheKey) {
    pending.delete(cacheKey);
    byPairId.delete(pairId);
  }
  publicExamBytesByPairId.delete(pairId);
}

export function getCachedPublicExamBytes(pairId: string): Buffer | undefined {
  return publicExamBytesByPairId.get(pairId);
}

export async function findLocalReading(id: string): Promise<LocalReading | undefined> {
  const cacheKey = byPairId.get(id);
  const entry = cacheKey ? pending.get(cacheKey) : undefined;
  if (!entry) return undefined;
  const reading = await entry;
  return { ...reading, cached: true, readMs: 0 };
}

async function parsePair(
  exam: Buffer,
  key: Buffer,
  expectedId: string | null,
  versionOverride = '',
) {
  const root = process.cwd();
  const dir = path.join(root, 'services', 'extractor');
  const bin = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const python = [dir, path.join(root, 'poc')]
    .map((d) => path.join(d, '.venv', ...bin))
    .find(existsSync);
  if (!python)
    throw new LocalDocumentError(
      'Inicie o projeto com npm.cmd run dev:local para preparar o leitor.',
    );
  const raw = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      python,
      [path.join(dir, 'parallel_reader.py'), '--bytes'],
      {
        windowsHide: true,
        timeout: 25000,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8',
        env: {
          NODE_ENV: 'development',
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
          ...(process.env.GEMINI_API_KEY ? { GEMINI_API_KEY: process.env.GEMINI_API_KEY } : {}),
          ...(process.env.GEMINI_CLASSIFIER_MODEL
            ? { GEMINI_CLASSIFIER_MODEL: process.env.GEMINI_CLASSIFIER_MODEL }
            : {}),
          ...(process.env.OCR_SPACE_API_KEY
            ? { OCR_SPACE_API_KEY: process.env.OCR_SPACE_API_KEY }
            : {}),
        },
      },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(
      JSON.stringify({
        exam: exam.toString('base64'),
        key: key.toString('base64'),
        allowGeneric: true,
        ...(versionOverride ? { version: versionOverride } : {}),
      }),
    );
  });
  const parsedJson: unknown = JSON.parse(raw);
  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    'error' in parsedJson &&
    typeof (parsedJson as { error?: unknown }).error === 'string'
  ) {
    const errObj = parsedJson as { error: string; versionsRequired?: unknown };
    if (
      Array.isArray(errObj.versionsRequired) &&
      errObj.versionsRequired.every((v): v is string => typeof v === 'string')
    ) {
      throw new AmbiguousVersionDocumentError(errObj.error, errObj.versionsRequired);
    }
    throw new LocalDocumentError(errObj.error);
  }
  const reading = localReadingSchema.parse(parsedJson);
  if (expectedId && reading.id !== expectedId)
    throw new LocalDocumentError('O caderno não corresponde ao gabarito.');
  return reading;
}

const KNOWN_KEY_HASHES = new Set(catalog.map((item) => item.key));

export async function loadLocalReading(
  exam: Buffer,
  key: Buffer,
  options?: { version?: string },
): Promise<LocalReading> {
  const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const examId = digest(exam);
  const keyId = digest(key);
  const versionOverride = (options?.version ?? '').trim();
  const entry = catalog.find((item) => item.exam === examId);
  if (entry && entry.key !== keyId) {
    throw new LocalDocumentError(
      'O gabarito não corresponde à versão cadastrada deste caderno. Confira o arquivo.',
    );
  }
  if (!entry && KNOWN_KEY_HASHES.has(keyId)) {
    throw new LocalDocumentError(
      'Este gabarito pertence a outro caderno do catálogo. Confira os dois arquivos.',
    );
  }
  const cacheKey = entry
    ? entry.exam
    : versionOverride
      ? `${examId}:${keyId}:v${versionOverride}`
      : `${examId}:${keyId}`;
  const cached = pending.get(cacheKey);
  if (cached) {
    const reading = await cached;
    return { ...reading, cached: true, readMs: 0 };
  }
  if (pending.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = pending.keys().next().value;
    if (oldestKey) {
      pending.delete(oldestKey);
      for (const [pid, ck] of byPairId.entries()) {
        if (ck === oldestKey) byPairId.delete(pid);
      }
    }
  }
  const promise = parsePair(exam, key, entry?.id ?? null, versionOverride);
  pending.set(cacheKey, promise);
  try {
    const reading = await promise;
    if (reading.id) {
      byPairId.set(reading.id, cacheKey);
      publicExamBytesByPairId.set(reading.id, exam);
    }
    return { ...reading, cached: false };
  } catch (error) {
    pending.delete(cacheKey);
    throw error;
  }
}

export const backgroundExtractionSchema = z.object({
  expectedTotal: z.number().int().positive(),
  extractedCount: z.number().int().nonnegative(),
  foundAnchorsCount: z.number().int().nonnegative(),
  cropValidatedCount: z.number().int().nonnegative(),
  missingNumbers: z.array(z.number().int().positive()),
  skippedCoverPages: z.array(z.number().int().positive()),
  skippedDiscursivePages: z.array(z.number().int().positive()),
  materials: z.array(
    z.object({
      pageNumber: z.number().int().positive(),
      fromQuestion: z.number().int().positive(),
      toQuestion: z.number().int().positive(),
      excerpt: z.string(),
    }),
  ),
  questions: z.array(
    z.object({
      questionNumber: z.number().int().positive(),
      pageNumber: z.number().int().positive(),
      statement: z.string().nullable(),
      options: z.array(z.object({ key: z.string(), text: z.string() })),
      cropValid: z.boolean(),
      cropReason: z.string(),
      status: z.enum(['EXTRACTED', 'PROVISIONAL_CROP_ONLY', 'PENDING_RECOVERY']),
    }),
  ),
  extractMs: z.number().nonnegative(),
});

export type BackgroundExtractionResult = z.infer<typeof backgroundExtractionSchema>;

/** Extracts objective question stems/options/materials in background without delaying objective score. */
export async function extractBackgroundQuestions(input: {
  exam: Buffer;
  total: number;
  choices: LocalReading['choices'];
  mode: LocalReading['mode'];
  bookletId: string;
}): Promise<BackgroundExtractionResult> {
  const root = process.cwd();
  const dir = path.join(root, 'services', 'extractor');
  const bin = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const python = [dir, path.join(root, 'poc')]
    .map((d) => path.join(d, '.venv', ...bin))
    .find(existsSync);
  if (!python) {
    throw new LocalDocumentError(
      'Inicie o projeto com npm.cmd run dev:local para preparar o leitor.',
    );
  }
  const raw = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      python,
      [path.join(dir, 'parallel_reader.py'), '--background'],
      {
        windowsHide: true,
        timeout: 45000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: 'utf8',
        env: {
          NODE_ENV: 'development',
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
          ...(process.env.GEMINI_API_KEY ? { GEMINI_API_KEY: process.env.GEMINI_API_KEY } : {}),
          ...(process.env.GEMINI_CLASSIFIER_MODEL
            ? { GEMINI_CLASSIFIER_MODEL: process.env.GEMINI_CLASSIFIER_MODEL }
            : {}),
          ...(process.env.OCR_SPACE_API_KEY
            ? { OCR_SPACE_API_KEY: process.env.OCR_SPACE_API_KEY }
            : {}),
        },
      },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(
      JSON.stringify({
        exam: input.exam.toString('base64'),
        total: input.total,
        choices: input.choices,
        mode: input.mode,
        bookletId: input.bookletId,
      }),
    );
  });
  const parsedJson: unknown = JSON.parse(raw);
  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    'error' in parsedJson &&
    typeof (parsedJson as { error?: unknown }).error === 'string'
  ) {
    throw new LocalDocumentError((parsedJson as { error: string }).error);
  }
  return backgroundExtractionSchema.parse(parsedJson);
}

/** Reads an uploaded answer sheet (photo or PDF) locally first; never caches candidate marks. */
export async function readLocalAnswerSheet(input: {
  sheet: Buffer;
  mimeType: string;
  total: number;
  choices: LocalReading['choices'];
  mode: LocalReading['mode'];
}): Promise<LocalSheetReading> {
  const root = process.cwd();
  const dir = path.join(root, 'services', 'extractor');
  const bin = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const python = [dir, path.join(root, 'poc')]
    .map((d) => path.join(d, '.venv', ...bin))
    .find(existsSync);
  if (!python) {
    throw new LocalDocumentError(
      'Inicie o projeto com npm.cmd run dev:local para preparar o leitor.',
    );
  }
  const raw = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      python,
      [path.join(dir, 'parallel_reader.py'), '--sheet'],
      {
        windowsHide: true,
        timeout: 25000,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8',
        env: {
          NODE_ENV: 'development',
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
          ...(process.env.GEMINI_API_KEY ? { GEMINI_API_KEY: process.env.GEMINI_API_KEY } : {}),
          ...(process.env.GEMINI_CLASSIFIER_MODEL
            ? { GEMINI_CLASSIFIER_MODEL: process.env.GEMINI_CLASSIFIER_MODEL }
            : {}),
          ...(process.env.OCR_SPACE_API_KEY
            ? { OCR_SPACE_API_KEY: process.env.OCR_SPACE_API_KEY }
            : {}),
        },
      },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(
      JSON.stringify({
        sheet: input.sheet.toString('base64'),
        mimeType: input.mimeType,
        total: input.total,
        choices: input.choices,
        mode: input.mode,
      }),
    );
  });
  const parsedJson: unknown = JSON.parse(raw);
  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    'error' in parsedJson &&
    typeof (parsedJson as { error?: unknown }).error === 'string'
  ) {
    throw new LocalDocumentError((parsedJson as { error: string }).error);
  }
  return localSheetReadingSchema.parse(parsedJson);
}
