export type AnalyticsErrorCode = 'VALIDATION_ERROR' | 'NOT_FOUND' | 'INTERNAL_ERROR';

export class AnalyticsError extends Error {
  constructor(
    public readonly code: AnalyticsErrorCode,
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AnalyticsError';
  }
}
