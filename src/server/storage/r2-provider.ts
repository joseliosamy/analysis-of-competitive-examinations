import 'server-only';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  type PresignedUploadResult,
  sanitizeStorageKey,
  type StorageProvider,
} from './types';

export interface R2StorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export class R2StorageProvider implements StorageProvider {
  readonly providerName = 'R2' as const;
  private readonly client: S3Client;
  private readonly bucketName: string;

  constructor(config: R2StorageConfig) {
    this.bucketName = config.bucketName.trim();
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${config.accountId.trim()}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId.trim(),
        secretAccessKey: config.secretAccessKey.trim(),
      },
      // Evita que @aws-sdk/client-s3 >= 3.729 injete x-amz-checksum-crc32 / x-amz-sdk-checksum-algorithm
      // em URLs pre-assinadas de PUT, o que quebra preflight CORS no Cloudflare R2.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async createPresignedUploadUrl(input: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadResult> {
    const safeKey = sanitizeStorageKey(input.key);
    const expiresInSeconds = input.expiresInSeconds ?? 900;
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: safeKey,
      ContentType: input.contentType,
    });
    const uploadUrl = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });

    return {
      key: safeKey,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': input.contentType },
      expiresInSeconds,
    };
  }

  async putObject(input: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const safeKey = sanitizeStorageKey(input.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: safeKey,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );
  }

  async getObject(key: string): Promise<Buffer> {
    const safeKey = sanitizeStorageKey(key);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucketName,
        Key: safeKey,
      }),
    );
    if (!response.Body) {
      throw new Error(`Objeto "${safeKey}" está vazio ou inacessível no R2.`);
    }
    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: safeKey,
      }),
    );
  }

  async exists(key: string): Promise<boolean> {
    try {
      const safeKey = sanitizeStorageKey(key);
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: safeKey,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
}
