import 'server-only';
import { z } from 'zod';

export const uuidSchema = z.string().uuid('Identificador UUID invalido.');

export class RepositoryValidationError extends Error {
  readonly code = 'VALIDATION_ERROR' as const;

  constructor(message: string) {
    super(message);
    this.name = 'RepositoryValidationError';
  }
}

export class ResourceNotFoundOrForbiddenError extends Error {
  readonly code = 'NOT_FOUND' as const;

  constructor(message = 'Recurso nao encontrado ou sem permissao de acesso.') {
    super(message);
    this.name = 'ResourceNotFoundOrForbiddenError';
  }
}

export function assertValidUuid(value: string, fieldName = 'id'): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new RepositoryValidationError(`Parametro ${fieldName} invalido.`);
  }
  return parsed.data;
}

export function assertOwnedResource<T>(record: T | undefined, entityLabel = 'Recurso'): T {
  if (!record) {
    throw new ResourceNotFoundOrForbiddenError(
      `${entityLabel} nao encontrado ou sem permissao de acesso.`,
    );
  }
  return record;
}
