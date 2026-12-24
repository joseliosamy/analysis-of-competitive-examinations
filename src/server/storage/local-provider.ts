import 'server-only';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type PresignedUploadResult,
  sanitizeStorageKey,
  type StorageProvider,
} from './types';

export class LocalStorageProvider implements StorageProvider {
  readonly providerName = 'LOCAL' as const;
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? path.resolve(process.cwd(), '.tmp', 'uploads');
  }

  private resolvePath(rawKey: string): string {
    const safeKey = sanitizeStorageKey(rawKey);
    const fullPath = path.resolve(this.baseDir, safeKey);
    if (!fullPath.startsWith(this.baseDir)) {
      throw new Error('Tentativa de acesso fora do diretório de uploads.');
    }
    return fullPath;
  }

  async createPresignedUploadUrl(input: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadResult> {
    const safeKey = sanitizeStorageKey(input.key);
    return {
      key: safeKey,
      uploadUrl: `/api/processing-jobs/local-upload?key=${encodeURIComponent(safeKey)}`,
      method: 'PUT',
      headers: { 'Content-Type': input.contentType },
      expiresInSeconds: input.expiresInSeconds ?? 900,
    };
  }

  async putObject(input: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const fullPath = this.resolvePath(input.key);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.body);
  }

  async getObject(key: string): Promise<Buffer> {
    const fullPath = this.resolvePath(key);
    return readFile(fullPath);
  }

  async deleteObject(key: string): Promise<void> {
    const fullPath = this.resolvePath(key);
    await rm(fullPath, { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      const fullPath = this.resolvePath(key);
      await stat(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}
