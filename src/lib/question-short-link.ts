const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_UUID_REGEX = /^[A-Za-z0-9_-]{22}$/;
const PUBLIC_ID_REGEX = /^#?(\d{1,10})$/;

/**
 * Converte um codigo numerico global (ex.: "100042" ou "#100042") em inteiro positivo seguro.
 * Retorna null se nao for um public_id numerico valido.
 */
export function parseQuestionPublicId(code: string): number | null {
  const match = PUBLIC_ID_REGEX.exec(code.trim());
  if (!match) return null;
  const parsed = Number.parseInt(match[1]!, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2_147_483_647) {
    return null;
  }
  return parsed;
}

/**
 * Formata o ID numerico global para exibicao na interface (ex.: #100042).
 */
export function formatQuestionPublicId(publicId: number): string {
  return `#${publicId}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64url: string): Uint8Array | null {
  try {
    const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Converte um UUID (36 caracteres) em um codigo curto base64url (22 caracteres)
 * para uso em links reduzidos de questoes (/q/<codigo>).
 */
export function encodeQuestionShortCode(id: string): string {
  const trimmed = id.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return trimmed;
  }
  const hex = trimmed.replace(/-/g, '').toLowerCase();
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytesToBase64Url(bytes);
}

/**
 * Decodifica um codigo curto base64url (22 caracteres) ou UUID bruto de volta para UUID canonico.
 * Retorna null se o codigo for invalido.
 */
export function decodeQuestionShortCode(code: string): string | null {
  const trimmed = code.trim();
  if (UUID_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (!SHORT_UUID_REGEX.test(trimmed)) {
    return null;
  }
  const bytes = base64UrlToBytes(trimmed);
  if (!bytes || bytes.length !== 16) {
    return null;
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return UUID_REGEX.test(uuid) ? uuid : null;
}

/**
 * Gera o caminho relativo reduzido que redireciona para a questao no Banco de Questoes.
 * Prefere o ID numerico global (`/q/100042`); cai para base64url do UUID quando nao disponivel.
 */
export function buildQuestionShortPath(questionIdOrPublicId: string | number): string {
  if (typeof questionIdOrPublicId === 'number' && Number.isSafeInteger(questionIdOrPublicId) && questionIdOrPublicId > 0) {
    return `/q/${questionIdOrPublicId}`;
  }
  return `/q/${encodeQuestionShortCode(String(questionIdOrPublicId))}`;
}
