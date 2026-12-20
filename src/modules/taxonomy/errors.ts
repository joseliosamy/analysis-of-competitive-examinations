export type TaxonomyErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'DUPLICATE_CATEGORY'
  | 'CYCLE_DETECTED'
  | 'MAX_DEPTH_EXCEEDED'
  | 'DEPENDENCY_EXISTS'
  | 'INACTIVE_TARGET';

export interface DuplicateNodeReference {
  kind: 'SUBJECT' | 'TOPIC';
  id: string;
  subjectId: string;
  name: string;
}

export interface DependencySummary {
  childrenCount: number;
  questionCount: number;
  weightCount?: number;
}

export class TaxonomyError extends Error {
  constructor(
    public readonly code: TaxonomyErrorCode,
    public readonly httpStatus: number,
    message: string,
    public readonly meta?: {
      existingNode?: DuplicateNodeReference;
      dependencies?: DependencySummary;
    },
  ) {
    super(message);
    this.name = 'TaxonomyError';
  }
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === '23505' || record.cause?.code === '23505';
}
