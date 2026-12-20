export type AssessmentErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'INVALID_ANSWER_OPTION'
  | 'INVALID_OFFICIAL_OPTION'
  | 'VERSION_CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export class AssessmentError extends Error {
  constructor(
    public readonly code: AssessmentErrorCode,
    public readonly statusCode: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AssessmentError';
  }
}
