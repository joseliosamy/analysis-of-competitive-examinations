export interface ParsedAnswerItem {
  n: number;
  status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED';
  value: 'TRUE' | 'FALSE' | string | null;
}

export interface AnswerTextParseResult {
  items: ParsedAnswerItem[];
  errors: string[];
  formatDetected: 'CONTINUOUS' | 'NUMBERED' | 'EMPTY';
}

const BLANK_TOKENS = new Set(['-', '.', '_', 'B', 'BRANCO', 'EM_BRANCO']);

function decodeAnswerToken(raw: string): { status: 'ANSWERED' | 'BLANK'; value: string | null } | null {
  const token = raw.trim().toUpperCase();
  if (!token) return null;
  if (BLANK_TOKENS.has(token)) {
    return { status: 'BLANK', value: null };
  }
  if (token === 'C' || token === 'CERTO' || token === 'TRUE' || token === 'V') {
    return { status: 'ANSWERED', value: 'TRUE' };
  }
  if (token === 'E' || token === 'ERRADO' || token === 'FALSE' || token === 'F') {
    return { status: 'ANSWERED', value: 'FALSE' };
  }
  return null;
}

/**
 * Parser deterministico de respostas em texto (sem IA).
 * Formatos suportados:
 *  1) Sequencia corrida: "CEECC-EC.B_"
 *  2) Numerado livre: "1C 2E 3-", "1: C", "1) Errado", uma por linha ou separado por virgula/ponto-e-virgula
 *  3) Simbolos de branco: "-", ".", "_", "B"
 */
export function parseAnswersText(
  rawText: string,
  expectedQuestions?: number,
): AnswerTextParseResult {
  const cleaned = rawText.trim();
  if (!cleaned) {
    return {
      items: expectedQuestions
        ? Array.from({ length: expectedQuestions }, (_, i) => ({
            n: i + 1,
            status: 'NOT_PROVIDED',
            value: null,
          }))
        : [],
      errors: [],
      formatDetected: 'EMPTY',
    };
  }

  const errors: string[] = [];
  const compactUpper = cleaned.replace(/\s+/g, '').toUpperCase();

  // Formato 1: sequencia corrida apenas com C/E/B/-/./_
  if (/^[CEB\-._]+$/.test(compactUpper)) {
    const items: ParsedAnswerItem[] = [];
    for (let i = 0; i < compactUpper.length; i += 1) {
      const ch = compactUpper[i]!;
      const decoded = decodeAnswerToken(ch);
      if (decoded) {
        items.push({ n: i + 1, status: decoded.status, value: decoded.value });
      }
    }
    if (expectedQuestions && items.length !== expectedQuestions) {
      errors.push(
        `A sequência informada possui ${items.length} resposta(s), mas a prova espera ${expectedQuestions}.`,
      );
    }
    return { items, errors, formatDetected: 'CONTINUOUS' };
  }

  // Formato 2: numerado livre (ex.: "1C 2E 3-", "1: C", "1) Errado", "1 - Branco")
  const pairRegex = /(\d+)\s*(?:[:.\-)=]\s*|\s*)([A-Za-zÀ-ÿ\-._]+)/g;
  const map = new Map<number, ParsedAnswerItem>();
  let match: RegExpExecArray | null;
  let matchedAny = false;

  while ((match = pairRegex.exec(cleaned)) !== null) {
    matchedAny = true;
    const n = Number.parseInt(match[1]!, 10);
    const rawVal = match[2]!;
    if (!Number.isFinite(n) || n <= 0) {
      errors.push(`Número de questão inválido: "${match[1]}".`);
      continue;
    }
    if (expectedQuestions && n > expectedQuestions) {
      errors.push(`Questão #${n} excede o total esperado da prova (${expectedQuestions}).`);
      continue;
    }
    const decoded = decodeAnswerToken(rawVal);
    if (!decoded) {
      errors.push(`Valor de resposta inválido na questão #${n}: "${rawVal}".`);
      continue;
    }
    if (map.has(n)) {
      errors.push(`Resposta duplicada informada para a questão #${n}.`);
    }
    map.set(n, { n, status: decoded.status, value: decoded.value });
  }

  if (!matchedAny) {
    errors.push(
      'Formato não reconhecido. Use sequência corrida (ex.: CEECC-E) ou numerado (ex.: 1C 2E 3- ou 1: C).',
    );
    return { items: [], errors, formatDetected: 'NUMBERED' };
  }

  if (expectedQuestions) {
    for (let n = 1; n <= expectedQuestions; n += 1) {
      if (!map.has(n)) {
        map.set(n, { n, status: 'NOT_PROVIDED', value: null });
      }
    }
  }

  const items = Array.from(map.values()).sort((a, b) => a.n - b.n);
  return { items, errors, formatDetected: 'NUMBERED' };
}
