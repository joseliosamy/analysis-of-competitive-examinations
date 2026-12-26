export type AnswerParserQuestionType = 'TRUE_FALSE' | 'SINGLE_CHOICE';

export interface ParseAnswersTextOptions {
  questionType?: AnswerParserQuestionType;
}

export interface ParsedAnswerItem {
  n: number;
  status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED';
  value: 'TRUE' | 'FALSE' | 'A' | 'B' | 'C' | 'D' | 'E' | string | null;
}

export interface AnswerTextParseResult {
  items: ParsedAnswerItem[];
  errors: string[];
  formatDetected: 'CONTINUOUS' | 'NUMBERED' | 'EMPTY';
}

const TF_BLANK_TOKENS = new Set(['-', '.', '_', 'B', 'BRANCO', 'EM_BRANCO']);
const MC_BLANK_TOKENS = new Set(['-', '.', '_', 'BRANCO', 'EM_BRANCO']);
const MC_LETTERS = new Set(['A', 'B', 'C', 'D', 'E']);

function decodeAnswerToken(
  raw: string,
  questionType: AnswerParserQuestionType,
): { status: 'ANSWERED' | 'BLANK'; value: string | null } | null {
  const token = raw.trim().toUpperCase();
  if (!token) return null;

  if (questionType === 'SINGLE_CHOICE') {
    if (MC_BLANK_TOKENS.has(token)) {
      return { status: 'BLANK', value: null };
    }
    if (MC_LETTERS.has(token)) {
      return { status: 'ANSWERED', value: token };
    }
    return null;
  }

  if (TF_BLANK_TOKENS.has(token)) {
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
 * Suporta TRUE_FALSE (C/E, branco: - . _ B) e SINGLE_CHOICE (A-E, branco: - . _).
 *
 * Formatos suportados:
 *  1) Sequencia corrida: "CEECC-EC.B_" (TF) ou "ABECD-A..." (MC)
 *  2) Numerado livre: "1C 2E 3-", "1A 2D 3- 4E", "1: B", uma por linha ou separado por virgula/ponto-e-virgula
 */
export function parseAnswersText(
  rawText: string,
  expectedQuestions?: number,
  options?: ParseAnswersTextOptions,
): AnswerTextParseResult {
  const questionType: AnswerParserQuestionType = options?.questionType ?? 'TRUE_FALSE';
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

  // Formato 1: sequencia corrida
  const continuousRegex =
    questionType === 'SINGLE_CHOICE' ? /^[ABCDE\-._]+$/ : /^[CEB\-._]+$/;

  if (continuousRegex.test(compactUpper)) {
    const items: ParsedAnswerItem[] = [];
    for (let i = 0; i < compactUpper.length; i += 1) {
      const ch = compactUpper[i]!;
      const decoded = decodeAnswerToken(ch, questionType);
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

  // Formato 2: numerado livre (ex.: "1C 2E 3-", "1A 2D 3- 4E", "1: B", "1) Errado", "1 - Branco")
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
    const decoded = decodeAnswerToken(rawVal, questionType);
    if (!decoded) {
      const allowedHint =
        questionType === 'SINGLE_CHOICE' ? 'A, B, C, D, E ou - para branco' : 'C, E ou B/- para branco';
      errors.push(
        `Valor de resposta inválido na questão #${n}: "${rawVal}" (permitido: ${allowedHint}).`,
      );
      continue;
    }
    if (map.has(n)) {
      errors.push(`Resposta duplicada informada para a questão #${n}.`);
    }
    map.set(n, { n, status: decoded.status, value: decoded.value });
  }

  if (!matchedAny) {
    const example =
      questionType === 'SINGLE_CHOICE'
        ? 'ABECD-A ou numerado (ex.: 1A 2D 3- 4E)'
        : 'CEECC-E ou numerado (ex.: 1C 2E 3- ou 1: C)';
    errors.push(`Formato não reconhecido. Use sequência corrida (ex.: ${example}).`);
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

export interface ParsedOfficialKeyItem {
  n: number;
  status: 'VALID' | 'FINAL' | 'PROVISIONAL' | 'VOID';
  value: string | null;
}

export interface OfficialKeyTextParseResult {
  items: ParsedOfficialKeyItem[];
  errors: string[];
  formatDetected: 'CONTINUOUS' | 'NUMBERED' | 'EMPTY';
}

const KEY_VOID_TOKENS = new Set(['X', '*', 'ANUL', 'ANUL.', 'ANULADA', 'ANULADO', 'NULA', 'NULO', 'VOID']);

function decodeOfficialKeyToken(
  raw: string,
  questionType: AnswerParserQuestionType,
  versionType: 'FINAL' | 'PROVISIONAL',
): { status: 'VALID' | 'FINAL' | 'PROVISIONAL' | 'VOID'; value: string | null } | null {
  const token = raw.trim().toUpperCase();
  if (!token) return null;

  if (KEY_VOID_TOKENS.has(token) || token.startsWith('ANUL')) {
    return { status: 'VOID', value: null };
  }

  if (questionType === 'SINGLE_CHOICE') {
    if (MC_LETTERS.has(token)) {
      return { status: versionType === 'FINAL' ? 'VALID' : 'PROVISIONAL', value: token };
    }
    return null;
  }

  if (token === 'C' || token === 'CERTO' || token === 'TRUE' || token === 'V') {
    return { status: versionType, value: 'TRUE' };
  }
  if (token === 'E' || token === 'ERRADO' || token === 'FALSE' || token === 'F') {
    return { status: versionType, value: 'FALSE' };
  }
  return null;
}

/**
 * Parser determinístico para GABARITO OFICIAL em texto (sem IA).
 * Suporta TRUE_FALSE (C/E, anulada: X * ANUL ANULADA) e SINGLE_CHOICE (A-E, anulada: X * ANUL ANULADA).
 */
export function parseOfficialKeyText(
  rawText: string,
  expectedQuestions?: number,
  options?: { questionType?: AnswerParserQuestionType; versionType?: 'FINAL' | 'PROVISIONAL' },
): OfficialKeyTextParseResult {
  const questionType: AnswerParserQuestionType = options?.questionType ?? 'TRUE_FALSE';
  const versionType: 'FINAL' | 'PROVISIONAL' = options?.versionType ?? 'FINAL';
  const cleaned = rawText.trim();
  if (!cleaned) {
    return { items: [], errors: [], formatDetected: 'EMPTY' };
  }

  const errors: string[] = [];
  const compactUpper = cleaned.replace(/\s+/g, '').toUpperCase();
  const continuousRegex =
    questionType === 'SINGLE_CHOICE' ? /^[ABCDEX*]+$/ : /^[CEX*]+$/;

  if (continuousRegex.test(compactUpper)) {
    const items: ParsedOfficialKeyItem[] = [];
    for (let i = 0; i < compactUpper.length; i += 1) {
      const ch = compactUpper[i]!;
      const decoded = decodeOfficialKeyToken(ch, questionType, versionType);
      if (decoded) {
        items.push({ n: i + 1, status: decoded.status, value: decoded.value });
      }
    }
    if (expectedQuestions && items.length !== expectedQuestions) {
      errors.push(
        `A sequência informada possui ${items.length} item(ns), mas a prova espera ${expectedQuestions}.`,
      );
    }
    return { items, errors, formatDetected: 'CONTINUOUS' };
  }

  const pairRegex = /(\d+)\s*(?:[:.\-)=–]\s*|\s*)([A-Za-zÀ-ÿ*]+)/g;
  const map = new Map<number, ParsedOfficialKeyItem>();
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
    const decoded = decodeOfficialKeyToken(rawVal, questionType, versionType);
    if (!decoded) {
      const allowedHint =
        questionType === 'SINGLE_CHOICE'
          ? 'A, B, C, D, E ou X/ANULADA'
          : 'C, E ou X/ANULADA';
      errors.push(
        `Valor de gabarito inválido na questão #${n}: "${rawVal}" (permitido: ${allowedHint}).`,
      );
      continue;
    }
    map.set(n, { n, status: decoded.status, value: decoded.value });
  }

  if (!matchedAny) {
    const example =
      questionType === 'SINGLE_CHOICE'
        ? 'ABECD* ou numerado (ex.: 1-B 2-D 37-Anul)'
        : 'CEEXCC ou numerado (ex.: 1C 2E 49X 50-Anulada)';
    errors.push(`Formato não reconhecido. Use sequência corrida (ex.: ${example}).`);
    return { items: [], errors, formatDetected: 'NUMBERED' };
  }

  const items = Array.from(map.values()).sort((a, b) => a.n - b.n);
  return { items, errors, formatDetected: 'NUMBERED' };
}
