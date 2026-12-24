/**
 * @deprecated Adaptador paralelo legado mantido apenas para compatibilidade com testes antigos.
 * Utilize `adaptCompactV2ToExamImportPayload` em `src/modules/imports/compact-v2-adapter.ts`.
 */
import { createHash } from 'node:crypto';
import type { ExtendedQuestionType } from '@/server/db/schema/question-bank';
import { IMPORT_SCHEMA_VERSION } from './contract';
import {
  IMPORT_SCHEMA_VERSION_V2,
  v2ImportPayloadSchema,
  type V2ImportPayload,
  type V2ValidationIssue,
} from './contract-v2';

export interface UnifiedQuestionFingerprintInput {
  questionType: ExtendedQuestionType;
  statement: string;
  options?: Array<{ key: string; text: string | null }>;
}

/**
 * Gera fingerprint deterministico do conteudo material da questao para deteccao
 * segura de possiveis duplicidades sem unir questoes materialmente distintas.
 */
export function computeQuestionContentHash(input: UnifiedQuestionFingerprintInput): string {
  const normalizedStatement = input.statement
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const normalizedOptions = (input.options ?? []).map((o) => ({
    key: o.key.trim().toUpperCase(),
    text: (o.text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase(),
  }));
  return createHash('sha256')
    .update(
      JSON.stringify({
        type: input.questionType,
        statement: normalizedStatement,
        options: normalizedOptions,
      }),
      'utf8',
    )
    .digest('hex');
}

export function detectImportSchemaVersion(rawJsonText: string): {
  version: '1.0' | '2.0' | 'UNKNOWN';
  parsed: unknown;
  parseError: string | null;
} {
  let cleaned = rawJsonText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return {
      version: 'UNKNOWN',
      parsed: null,
      parseError: 'O conteúdo informado não é um JSON válido.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      version: 'UNKNOWN',
      parsed: null,
      parseError: 'O JSON deve ser um objeto na raiz.',
    };
  }

  const sv = (parsed as Record<string, unknown>).schema_version;
  if (sv === IMPORT_SCHEMA_VERSION_V2) {
    return { version: '2.0', parsed, parseError: null };
  }
  if (sv === IMPORT_SCHEMA_VERSION || sv === undefined) {
    return { version: '1.0', parsed, parseError: null };
  }
  return {
    version: 'UNKNOWN',
    parsed,
    parseError: `Versão de contrato JSON não suportada: "${String(sv)}". Use "1.0" ou "2.0".`,
  };
}

/**
 * Valida estrutural e semanticamente um payload JSON v2.0.
 * Distingue erros impeditivos (ERROR) de alertas revisaveis (WARNING/INFO).
 */
export function validateV2ImportPayload(rawParsed: unknown): {
  ok: boolean;
  payload: V2ImportPayload | null;
  issues: V2ValidationIssue[];
  duplicateContentHashes: string[];
  summary: {
    totalQuestions: number;
    byType: Record<string, number>;
    voidCount: number;
    blankCount: number;
    illegibleCount: number;
    missingAnswerKeyCount: number;
    materialsCount: number;
    bookletsCount: number;
    answerKeyVersionsCount: number;
  };
} {
  const result = v2ImportPayloadSchema.safeParse(rawParsed);
  const issues: V2ValidationIssue[] = [];

  if (!result.success) {
    for (const err of result.error.issues) {
      issues.push({
        severity: 'ERROR',
        code: 'SCHEMA_VALIDATION_ERROR',
        path: err.path.join('.'),
        message: err.message,
      });
    }
    return {
      ok: false,
      payload: null,
      issues,
      duplicateContentHashes: [],
      summary: {
        totalQuestions: 0,
        byType: {},
        voidCount: 0,
        blankCount: 0,
        illegibleCount: 0,
        missingAnswerKeyCount: 0,
        materialsCount: 0,
        bookletsCount: 0,
        answerKeyVersionsCount: 0,
      },
    };
  }

  const data = result.data;
  const docKeys = new Set(data.source_documents.map((d) => d.doc_key));
  const bookletCodes = new Set(data.exam.booklets.map((b) => b.code));
  const materialKeys = new Set(data.materials.map((m) => m.material_key));
  const seenNumbers = new Set<string>();
  const seenHashes = new Map<string, number>();
  const duplicateContentHashes: string[] = [];

  const byType: Record<string, number> = {};
  let voidCount = 0;
  let blankCount = 0;
  let illegibleCount = 0;
  let missingAnswerKeyCount = 0;

  for (const mat of data.materials) {
    if (mat.source_doc_key && !docKeys.has(mat.source_doc_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_SOURCE_DOC_REF',
        path: `materials.${mat.material_key}.source_doc_key`,
        message: `Material "${mat.material_key}" referencia documento inexistente "${mat.source_doc_key}".`,
      });
    }
  }

  for (const q of data.questions) {
    byType[q.question_type] = (byType[q.question_type] ?? 0) + 1;

    const numKey = `${q.booklet_code ?? 'DEFAULT'}::${q.question_number}`;
    if (seenNumbers.has(numKey)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_QUESTION_NUMBER',
        path: `questions[${q.question_number}]`,
        message: `Questão ${q.question_number} duplicada no caderno "${q.booklet_code ?? 'padrão'}".`,
      });
    }
    seenNumbers.add(numKey);

    if (q.booklet_code && bookletCodes.size > 0 && !bookletCodes.has(q.booklet_code)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_BOOKLET_CODE',
        path: `questions[${q.question_number}].booklet_code`,
        message: `Questão ${q.question_number} referencia caderno inexistente "${q.booklet_code}".`,
      });
    }

    if (q.source_doc_key && docKeys.size > 0 && !docKeys.has(q.source_doc_key)) {
      issues.push({
        severity: 'ERROR',
        code: 'UNKNOWN_SOURCE_DOC_REF',
        path: `questions[${q.question_number}].source_doc_key`,
        message: `Questão ${q.question_number} referencia documento inexistente "${q.source_doc_key}".`,
      });
    }

    for (const ref of q.material_refs) {
      if (!materialKeys.has(ref)) {
        issues.push({
          severity: 'ERROR',
          code: 'UNKNOWN_MATERIAL_REF',
          path: `questions[${q.question_number}].material_refs`,
          message: `Questão ${q.question_number} referencia material compartilhado inexistente "${ref}".`,
        });
      }
    }

    if (
      (q.question_type === 'SINGLE_CHOICE' || q.question_type === 'MULTIPLE_SELECT') &&
      q.options.length < 2
    ) {
      issues.push({
        severity: 'ERROR',
        code: 'MISSING_OPTIONS',
        path: `questions[${q.question_number}].options`,
        message: `Questão ${q.question_number} (${q.question_type}) exige pelo menos 2 alternativas.`,
      });
    }

    if (q.official_answer.status === 'VOID') voidCount += 1;
    if (q.official_answer.status === 'MISSING') {
      missingAnswerKeyCount += 1;
      issues.push({
        severity: 'WARNING',
        code: 'MISSING_OFFICIAL_ANSWER',
        path: `questions[${q.question_number}].official_answer`,
        message: `Questão ${q.question_number} está sem gabarito oficial informado.`,
      });
    }
    if (q.user_answer.state === 'BLANK') blankCount += 1;
    if (q.user_answer.state === 'ILLEGIBLE') {
      illegibleCount += 1;
      issues.push({
        severity: 'WARNING',
        code: 'ILLEGIBLE_USER_ANSWER',
        path: `questions[${q.question_number}].user_answer`,
        message: `Resposta da questão ${q.question_number} foi marcada como ilegível e requer revisão.`,
      });
    }

    const hash = computeQuestionContentHash({
      questionType: q.question_type,
      statement: q.statement,
      options: q.options,
    });
    const prev = seenHashes.get(hash);
    if (prev !== undefined) {
      duplicateContentHashes.push(hash);
      issues.push({
        severity: 'WARNING',
        code: 'POSSIBLE_DUPLICATE_QUESTION',
        path: `questions[${q.question_number}]`,
        message: `Questão ${q.question_number} possui conteúdo idêntico ao da questão ${prev}.`,
      });
    } else {
      seenHashes.set(hash, q.question_number);
    }
  }

  const hasBlockingError = issues.some((i) => i.severity === 'ERROR');

  return {
    ok: !hasBlockingError,
    payload: data,
    issues,
    duplicateContentHashes: Array.from(new Set(duplicateContentHashes)),
    summary: {
      totalQuestions: data.questions.length,
      byType,
      voidCount,
      blankCount,
      illegibleCount,
      missingAnswerKeyCount,
      materialsCount: data.materials.length,
      bookletsCount: data.exam.booklets.length,
      answerKeyVersionsCount: data.answer_keys.length,
    },
  };
}
