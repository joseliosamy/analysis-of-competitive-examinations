/**
 * Aritmetica decimal exata em ponto fixo (BigInt) para o Motor de Avaliacao.
 * Evita erros de ponto flutuante IEEE-754 (ex.: 0.1 + 0.2 !== 0.30000000000000004).
 *
 * Escalas utilizadas:
 * - SCALE_4 (10^4): representa valores NUMERIC(8, 4) do PostgreSQL (pontos e pesos).
 * - SCALE_12 (10^12): produto exato de (pontos [10^4] * pesoQuestao [10^4] * pesoMateria [10^4]) sem arredondamento intermediario.
 */
export const SCALE_4 = 10_000n;
export const SCALE_8 = 100_000_000n;
export const SCALE_12 = 1_000_000_000_000n;

export function parseToScaled4(input: string | number | null | undefined, fallback = 0n): bigint {
  if (input === null || input === undefined) return fallback;

  const raw = typeof input === 'number' ? input.toFixed(6) : String(input).trim();
  if (!raw) return fallback;

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new Error(`Valor decimal inválido: "${String(input)}".`);
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = BigInt(match[2] ?? '0');
  const fracRaw = (match[3] ?? '').padEnd(5, '0');
  const first4 = BigInt(fracRaw.slice(0, 4));
  const fifthDigit = Number(fracRaw[4] ?? '0');
  const roundedFrac = fifthDigit >= 5 ? first4 + 1n : first4;

  return sign * (intPart * SCALE_4 + roundedFrac);
}

export function scale4ToScale12(val4: bigint): bigint {
  return val4 * SCALE_8;
}

export function maxBigInt(a: bigint, b: bigint): bigint {
  return a >= b ? a : b;
}

/**
 * Arredonda um inteiro em escala 10^12 para `decimals` casas decimais (half-away-from-zero)
 * apenas na fronteira de saida/apresentacao.
 */
export function formatScaled12(value12: bigint, decimals: 2 | 4 = 2): string {
  const isNegative = value12 < 0n;
  const abs = isNegative ? -value12 : value12;

  const targetScale = decimals === 4 ? 10_000n : 100n;
  const divisor = SCALE_12 / targetScale;
  const half = divisor / 2n;

  const roundedUnits = (abs + half) / divisor;
  if (roundedUnits === 0n) {
    return `0.${'0'.repeat(decimals)}`;
  }

  const intPart = roundedUnits / targetScale;
  const fracPart = (roundedUnits % targetScale).toString().padStart(decimals, '0');
  return `${isNegative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function scaled12ToNumber(value12: bigint, decimals: 2 | 4 = 2): number {
  return Number(formatScaled12(value12, decimals));
}

/**
 * Calcula percentual (0..100) com 2 casas decimais exatas, ou `null` quando o denominador e zero (BR-008).
 */
export function computePercentageOrNull(numerator: number, denominator: number): number | null {
  if (denominator <= 0) {
    return null;
  }
  const basisPoints = Math.round((numerator * 10_000) / denominator);
  return basisPoints / 100;
}
