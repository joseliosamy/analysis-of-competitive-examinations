import path from 'node:path';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

export const MAX_EXAM_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_ANSWER_KEY_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ANSWER_SHEET_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB

export type UploadSlotKind = 'exam' | 'key' | 'omr';

export interface UploadValidationInput {
  slot: UploadSlotKind;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
}

export function getMaxBytesForSlot(slot: UploadSlotKind): number {
  if (slot === 'exam') return MAX_EXAM_PDF_BYTES;
  if (slot === 'key') return MAX_ANSWER_KEY_PDF_BYTES;
  return MAX_ANSWER_SHEET_IMAGE_BYTES;
}

export function validateUploadMetadata(input: UploadValidationInput): void {
  const ext = path.extname(input.fileName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new Error(
      `Extensão de arquivo não permitida (${ext || 'ausente'}). Permitidas: PDF, JPG, PNG ou WEBP.`,
    );
  }

  const normalizedMime = input.mimeType.trim().toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(normalizedMime)) {
    throw new Error(
      `Tipo MIME não permitido (${normalizedMime || 'ausente'}). Permitidos: PDF, JPG, PNG ou WEBP.`,
    );
  }

  if ((input.slot === 'exam' || input.slot === 'key') && normalizedMime !== 'application/pdf') {
    throw new Error('Caderno de prova e gabarito oficial devem ser enviados em formato PDF.');
  }

  if (input.sizeBytes !== undefined) {
    if (input.sizeBytes <= 0) {
      throw new Error('O arquivo informado está vazio.');
    }
    const maxBytes = getMaxBytesForSlot(input.slot);
    if (input.sizeBytes > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024));
      throw new Error(`O arquivo excede o limite máximo de ${maxMb} MB para este slot.`);
    }
  }
}

export function sanitizeStorageKey(rawKey: string): string {
  const normalized = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    throw new Error('Chave de armazenamento inválida.');
  }
  return normalized;
}

export function buildJobStorageKey(jobId: string, slot: UploadSlotKind, fileName: string): string {
  const ext = path.extname(fileName).toLowerCase() || (slot === 'omr' ? '.jpg' : '.pdf');
  const safeExt = ALLOWED_UPLOAD_EXTENSIONS.has(ext) ? ext : slot === 'omr' ? '.jpg' : '.pdf';
  return `jobs/${jobId}/${slot}${safeExt}`;
}

export interface PresignedUploadResult {
  key: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export interface StorageProvider {
  readonly providerName: 'LOCAL' | 'R2';
  createPresignedUploadUrl(input: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadResult>;
  putObject(input: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
