import { createHash } from 'node:crypto';

function normalizeFingerprintPart(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fingerprint deterministico para identificar a mesma questao mesmo quando importada
 * por diferentes tenants/usuarios em `qb_questions`.
 */
export function buildQuestionFingerprint(input: {
  stem: string;
  board?: string | null;
  year?: number | null;
}): string {
  const canonical = [
    normalizeFingerprintPart(input.stem),
    normalizeFingerprintPart(input.board),
    input.year ? String(input.year) : '',
  ].join('|');

  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 32);
}

/**
 * Retorna um nome publico seguro para exibir em comentarios da comunidade.
 * Nunca expoe e-mail, tenant_id ou identificadores sensiveis.
 */
export function buildSafeAuthorDisplayName(rawName: string | null | undefined): string {
  const cleaned = (rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.includes('@')) {
    return 'Estudante';
  }
  return cleaned.slice(0, 80);
}

export function buildAuthorInitials(displayName: string): string {
  const parts = displayName
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (parts.length === 0) return 'ES';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}
