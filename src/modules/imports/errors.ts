export type ImportErrorCode =
  | 'VALIDATION_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'ALREADY_COMMITTED'
  | 'BLOCKING_ERRORS_PRESENT'
  | 'UNRESOLVED_CATEGORIES'
  | 'DUPLICATE_CONFIRMATION_REQUIRED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export class ImportError extends Error {
  constructor(
    public readonly code: ImportErrorCode,
    public readonly statusCode: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}
