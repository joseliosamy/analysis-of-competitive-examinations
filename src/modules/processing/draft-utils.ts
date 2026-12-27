import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';

export interface WeightRuleRange {
  from: number;
  to: number;
  weight: number;
  label?: string;
}

export interface BlockingDraftError {
  questionNumber: number | null;
  field: string;
  code: string;
  message: string;
  targetTab: 'answers' | 'official' | 'text' | 'classifications';
}

export interface PerQuestionScoreRow {
  n: number;
  tipo: string;
  respostaUsuario: string;
  gabaritoOficial: string;
  status: 'Acerto' | 'Erro' | 'Em branco' | 'Anulada' | 'Pendente';
  peso: number;
  pontos: number;
  qtdAlternativas: number;
}

export const CANONICAL_MC_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;

export function sortOptionKeys(keys: Iterable<string>): string[] {
  const unique = Array.from(
    new Set(
      Array.from(keys)
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean),
    ),
  );
  return unique.sort((a, b) => {
    const ia = (CANONICAL_MC_KEYS as readonly string[]).indexOf(a);
    const ib = (CANONICAL_MC_KEYS as readonly string[]).indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

export function sortQuestionOptions(
  options: Array<[string, string | null]>,
): Array<[string, string | null]> {
  return [...options].sort(([a], [b]) => {
    const ka = a.trim().toUpperCase();
    const kb = b.trim().toUpperCase();
    const ia = (CANONICAL_MC_KEYS as readonly string[]).indexOf(ka);
    const ib = (CANONICAL_MC_KEYS as readonly string[]).indexOf(kb);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return ka.localeCompare(kb);
  });
}

export function resolveDraftQuestionWeight(
  questionNumber: number,
  explicitWeight?: number | null,
  weightRules?: WeightRuleRange[] | null,
): number {
  if (weightRules && weightRules.length > 0) {
    const matched = weightRules.find(
      (r) => questionNumber >= r.from && questionNumber <= r.to && r.weight > 0,
    );
    if (matched) return matched.weight;
  }
  return explicitWeight && explicitWeight > 0 ? explicitWeight : 1;
}

/**
 * Coleta todos os erros impeditivos reais do rascunho v2.0 (espelha regras do validator.ts).
 */
export function collectBlockingDraftErrors(draft: CompactV2ImportPayload): BlockingDraftError[] {
  const errors: BlockingDraftError[] = [];
  const seenNumbers = new Set<number>();

  if (draft.exam.title && draft.exam.title.trim().length > 0 && draft.exam.title.trim().length < 2) {
    errors.push({
      questionNumber: null,
      field: 'exam.title',
      code: 'INVALID_EXAM_TITLE',
      message: 'O título da prova deve ter pelo menos 2 caracteres.',
      targetTab: 'text',
    });
  }

  if (draft.exam.exam_date && !/^\d{4}-\d{2}-\d{2}$/.test(draft.exam.exam_date.trim())) {
    errors.push({
      questionNumber: null,
      field: 'exam.exam_date',
      code: 'INVALID_EXAM_DATE',
      message: `Data de aplicação inválida ("${draft.exam.exam_date}"). Use YYYY-MM-DD ou deixe em branco.`,
      targetTab: 'text',
    });
  }

  for (const q of draft.questions) {
    const rawType = (q.t || 'TRUE_FALSE').trim().toUpperCase();
    const isMC = rawType === 'SINGLE_CHOICE' || rawType === 'MULTIPLE_CHOICE';

    if (seenNumbers.has(q.n)) {
      errors.push({
        questionNumber: q.n,
        field: `questions[${q.n}].n`,
        code: 'DUPLICATE_QUESTION_NUMBER',
        message: `Questão #${q.n}: número de questão duplicado no rascunho.`,
        targetTab: 'text',
      });
    }
    seenNumbers.add(q.n);

    if (!q.s || !q.s.trim()) {
      errors.push({
        questionNumber: q.n,
        field: `questions[${q.n}].s`,
        code: 'EMPTY_STATEMENT',
        message: `Questão #${q.n}: enunciado está vazio.`,
        targetTab: 'text',
      });
    }

    const validKeys = new Set<string>();
    if (isMC) {
      const opts = q.a ?? [];
      if (opts.length < 2) {
        errors.push({
          questionNumber: q.n,
          field: `questions[${q.n}].a`,
          code: 'MISSING_OPTIONS',
          message: `Questão #${q.n} (${rawType}): exige pelo menos 2 alternativas em "a".`,
          targetTab: 'text',
        });
      }
      for (const [rawKey] of opts) {
        const k = (rawKey ?? '').trim().toUpperCase();
        if (!k) continue;
        if (validKeys.has(k)) {
          errors.push({
            questionNumber: q.n,
            field: `questions[${q.n}].a`,
            code: 'DUPLICATE_OPTION_KEY',
            message: `Questão #${q.n}: alternativa "${k}" duplicada.`,
            targetTab: 'text',
          });
        }
        validKeys.add(k);
      }
    } else {
      validKeys.add('TRUE');
      validKeys.add('FALSE');
    }

    const gStatus = q.g.status.trim().toUpperCase();
    if (
      gStatus === 'FINAL' ||
      gStatus === 'VALID' ||
      gStatus === 'CONFIRMED' ||
      gStatus === 'DEFINED' ||
      gStatus === 'PROVISIONAL'
    ) {
      const gVal = normalizeChoice(q.g.value, q.t);
      if (!gVal) {
        errors.push({
          questionNumber: q.n,
          field: `questions[${q.n}].g`,
          code: 'MISSING_OFFICIAL_ANSWER_VALUE',
          message: `Questão #${q.n}: gabarito marcado como definido, mas sem valor informado.`,
          targetTab: 'official',
        });
      } else if (validKeys.size > 0 && !validKeys.has(gVal)) {
        const sortedPresent = sortOptionKeys(validKeys);
        const isMissingExtractedLetter =
          isMC && (CANONICAL_MC_KEYS as readonly string[]).includes(gVal);
        errors.push({
          questionNumber: q.n,
          field: `questions[${q.n}].g`,
          code: 'OFFICIAL_ANSWER_OUT_OF_OPTIONS',
          message: isMissingExtractedLetter
            ? `Questão #${q.n}: alternativa "${gVal}" ausente na extração (encontradas: ${sortedPresent.join(', ')}). Adicione a alternativa ${gVal} ou ajuste o gabarito oficial.`
            : `Questão #${q.n}: gabarito "${gVal}" não corresponde às alternativas (${sortedPresent.join(', ')}).`,
          targetTab: isMissingExtractedLetter ? 'text' : 'official',
        });
      }
    }

    const uStatus = q.u.status.trim().toUpperCase();
    if (uStatus === 'ANSWERED') {
      const uVal = normalizeChoice(q.u.value, q.t);
      if (uVal && validKeys.size > 0 && !validKeys.has(uVal)) {
        const sortedPresent = sortOptionKeys(validKeys);
        const isMissingExtractedLetter =
          isMC && (CANONICAL_MC_KEYS as readonly string[]).includes(uVal);
        errors.push({
          questionNumber: q.n,
          field: `questions[${q.n}].u`,
          code: 'USER_ANSWER_OUT_OF_OPTIONS',
          message: isMissingExtractedLetter
            ? `Questão #${q.n}: alternativa "${uVal}" ausente na extração (encontradas: ${sortedPresent.join(', ')}). Adicione a alternativa ${uVal} ou altere sua resposta.`
            : `Questão #${q.n}: resposta "${uVal}" não corresponde às alternativas (${sortedPresent.join(', ')}).`,
          targetTab: isMissingExtractedLetter ? 'text' : 'answers',
        });
      }
    }
  }

  return errors;
}

export function computePerQuestionBreakdown(draft: CompactV2ImportPayload): PerQuestionScoreRow[] {
  const scoring = draft.exam.scoring ?? {
    correct: 1,
    wrong: -1,
    blank: 0,
    void_policy: 'AWARD_TO_ALL',
    allow_negative: true,
  };
  const voidPolicy = normalizeVoidPolicyKey(scoring.void_policy);
  const weightRules = scoring.weight_rules;

  return draft.questions.map((q) => {
    const peso = resolveDraftQuestionWeight(q.n, q.w, weightRules);
    const gStatus = q.g.status.toUpperCase();
    const uStatus = q.u.status.toUpperCase();
    const isVoid = gStatus === 'VOID';
    const isUnknownKey = gStatus === 'UNKNOWN';
    const userNorm = uStatus === 'ANSWERED' ? normalizeChoice(q.u.value, q.t) : null;
    const offNorm = !isVoid && !isUnknownKey ? normalizeChoice(q.g.value, q.t) : null;

    const formatVal = (val: string | null) => {
      if (!val) return '—';
      if (q.t?.toUpperCase() === 'TRUE_FALSE') {
        if (val === 'TRUE') return 'C';
        if (val === 'FALSE') return 'E';
      }
      return val;
    };

    const respostaUsuario =
      uStatus === 'BLANK'
        ? 'Branco'
        : uStatus === 'UNREADABLE'
          ? 'Ilegível'
          : uStatus === 'ANSWERED'
            ? formatVal(userNorm)
            : '—';
    const gabaritoOficial = isVoid ? 'Anulada' : isUnknownKey ? 'Sem gabarito' : formatVal(offNorm);
    const qtdAlternativas = q.t?.toUpperCase() === 'TRUE_FALSE' ? 2 : (q.a?.length ?? 0);

    if (isVoid) {
      const pts = voidPolicy === 'AWARD_ALL' ? Math.round(scoring.correct * peso * 100) / 100 : 0;
      return {
        n: q.n,
        tipo: q.t,
        respostaUsuario,
        gabaritoOficial,
        status: 'Anulada',
        peso,
        pontos: pts,
        qtdAlternativas,
      };
    }

    if (isUnknownKey) {
      return {
        n: q.n,
        tipo: q.t,
        respostaUsuario,
        gabaritoOficial,
        status: 'Pendente',
        peso,
        pontos: 0,
        qtdAlternativas,
      };
    }

    if (uStatus === 'BLANK' || uStatus === 'NOT_PROVIDED' || uStatus === 'UNREADABLE' || uStatus === 'UNKNOWN') {
      return {
        n: q.n,
        tipo: q.t,
        respostaUsuario,
        gabaritoOficial,
        status: uStatus === 'BLANK' ? 'Em branco' : 'Pendente',
        peso,
        pontos: Math.round(scoring.blank * peso * 100) / 100,
        qtdAlternativas,
      };
    }

    if (offNorm && userNorm && offNorm === userNorm) {
      return {
        n: q.n,
        tipo: q.t,
        respostaUsuario,
        gabaritoOficial,
        status: 'Acerto',
        peso,
        pontos: Math.round(scoring.correct * peso * 100) / 100,
        qtdAlternativas,
      };
    }

    return {
      n: q.n,
      tipo: q.t,
      respostaUsuario,
      gabaritoOficial,
      status: 'Erro',
      peso,
      pontos: Math.round(scoring.wrong * peso * 100) / 100,
      qtdAlternativas,
    };
  });
}

export interface DraftScoreSummary {
  expectedQuestions: number;
  extractedQuestions: number;
  answeredCount: number;
  blankCount: number;
  notProvidedCount: number;
  unreadableCount: number;
  voidCount: number;
  unknownKeyCount: number;
  lowConfidenceCount: number;
  unresolvedClassificationsCount: number;
  statementWarningCount: number;
  pendingTotalCount: number;
  correctCount: number;
  incorrectCount: number;
  awardedVoidCount: number;
  netScore: number;
  maxPossibleScore: number;
  accuracyPercent: number | null;
}

function normalizeChoice(raw: unknown, questionType?: string): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;
  if (questionType?.toUpperCase() === 'SINGLE_CHOICE') {
    return s;
  }
  if (s === 'C' || s === 'CERTO' || s === 'TRUE' || s === 'V') return 'TRUE';
  if (s === 'E' || s === 'ERRADO' || s === 'FALSE' || s === 'F') return 'FALSE';
  return s;
}

export function normalizeVoidPolicyKey(
  raw: string | undefined | null,
): 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS' {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'AWARD_ALL' || upper === 'AWARD_TO_ALL' || upper === 'AWARD_ALL_CANDIDATES') {
    return 'AWARD_ALL';
  }
  if (upper === 'CUSTOM_POINTS' || upper === 'CUSTOM') {
    return 'CUSTOM_POINTS';
  }
  return 'EXCLUDE_FROM_TOTAL';
}

export function findSuspiciousStatementIssues(statement: string): string[] {
  const issues: string[] = [];
  if (statement.includes('\uFFFD')) {
    issues.push('Caractere de substituição () detectado no texto.');
  }
  if (/[\uE000-\uF8FF]/.test(statement)) {
    issues.push('Glifo privado/símbolo suspeito extraído do PDF.');
  }
  if (/[a-zà-ú]{25,}/i.test(statement)) {
    issues.push('Possíveis palavras grudadas detectadas na extração.');
  }
  if (statement.trim().length < 15) {
    issues.push('Enunciado muito curto — verifique se o texto foi cortado.');
  }
  return issues;
}

export function recomputeDraftValidation(
  draft: CompactV2ImportPayload,
): CompactV2ImportPayload {
  const expected =
    draft.validation?.expected_questions ??
    draft.booklets[0]?.expected_questions ??
    draft.questions.length;

  const seen = new Set<number>();
  const duplicated: number[] = [];
  const presentNumbers = new Set<number>();
  const unresolvedAnswers: number[] = [];
  const unresolvedClassifications: number[] = [];
  const reviewRequired = new Set<number>();

  const taxMap = new Map(draft.taxonomies.map((t) => [t.id, t]));

  for (const q of draft.questions) {
    if (seen.has(q.n)) {
      if (!duplicated.includes(q.n)) duplicated.push(q.n);
    }
    seen.add(q.n);
    presentNumbers.add(q.n);

    const uStatus = q.u.status.toUpperCase();
    if (uStatus === 'UNREADABLE' || uStatus === 'UNKNOWN') {
      unresolvedAnswers.push(q.n);
      reviewRequired.add(q.n);
    }

    const gStatus = q.g.status.toUpperCase();
    if (gStatus === 'UNKNOWN') {
      reviewRequired.add(q.n);
    }

    if (!q.c || q.c.length === 0) {
      unresolvedClassifications.push(q.n);
      reviewRequired.add(q.n);
    } else {
      const hasLow = q.c.some((cid) => taxMap.get(cid)?.confidence === 'LOW');
      if (hasLow) {
        reviewRequired.add(q.n);
      }
    }

    if (findSuspiciousStatementIssues(q.s).length > 0) {
      reviewRequired.add(q.n);
    }
  }

  const missing: number[] = [];
  if (expected > 0) {
    for (let n = 1; n <= expected; n += 1) {
      if (!presentNumbers.has(n)) {
        missing.push(n);
      }
    }
  }

  return {
    ...draft,
    validation: {
      expected_questions: expected,
      extracted_questions: draft.questions.length,
      missing_numbers: missing.sort((a, b) => a - b),
      duplicated_numbers: duplicated.sort((a, b) => a - b),
      unresolved_answers: unresolvedAnswers.sort((a, b) => a - b),
      unresolved_classifications: unresolvedClassifications.sort((a, b) => a - b),
      review_required: Array.from(reviewRequired).sort((a, b) => a - b),
    },
  };
}

export function computeDraftSummary(draft: CompactV2ImportPayload): DraftScoreSummary {
  const scoring = draft.exam.scoring ?? {
    correct: 1,
    wrong: -1,
    blank: 0,
    void_policy: 'AWARD_TO_ALL',
    allow_negative: true,
  };
  const voidPolicy = normalizeVoidPolicyKey(scoring.void_policy);
  const taxMap = new Map(draft.taxonomies.map((t) => [t.id, t]));

  let answeredCount = 0;
  let blankCount = 0;
  let notProvidedCount = 0;
  let unreadableCount = 0;
  let voidCount = 0;
  let unknownKeyCount = 0;
  let lowConfidenceCount = 0;
  let unresolvedClassificationsCount = 0;
  let statementWarningCount = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let awardedVoidCount = 0;

  let rawScore = 0;
  let maxPossibleScore = 0;

  for (const q of draft.questions) {
    const peso = resolveDraftQuestionWeight(q.n, q.w, scoring.weight_rules);
    const gStatus = q.g.status.toUpperCase();
    const uStatus = q.u.status.toUpperCase();
    const isVoid = gStatus === 'VOID';
    const isUnknownKey = gStatus === 'UNKNOWN';

    if (isVoid) voidCount += 1;
    if (isUnknownKey) unknownKeyCount += 1;

    if (uStatus === 'ANSWERED') answeredCount += 1;
    else if (uStatus === 'BLANK') blankCount += 1;
    else if (uStatus === 'UNREADABLE' || uStatus === 'UNKNOWN') unreadableCount += 1;
    else notProvidedCount += 1;

    if (!q.c || q.c.length === 0) {
      unresolvedClassificationsCount += 1;
    } else if (q.c.some((cid) => taxMap.get(cid)?.confidence === 'LOW')) {
      lowConfidenceCount += 1;
    }

    if (findSuspiciousStatementIssues(q.s).length > 0) {
      statementWarningCount += 1;
    }

    if (isVoid) {
      if (voidPolicy === 'AWARD_ALL') {
        awardedVoidCount += 1;
        rawScore += scoring.correct * peso;
        maxPossibleScore += scoring.correct * peso;
      }
      continue;
    }

    if (isUnknownKey) continue;

    maxPossibleScore += scoring.correct * peso;

    if (uStatus === 'BLANK' || uStatus === 'NOT_PROVIDED' || uStatus === 'UNREADABLE' || uStatus === 'UNKNOWN') {
      rawScore += scoring.blank * peso;
      continue;
    }

    const officialVal = normalizeChoice(q.g.value, q.t);
    const userVal = normalizeChoice(q.u.value, q.t);
    if (officialVal && userVal) {
      if (officialVal === userVal) {
        correctCount += 1;
        rawScore += scoring.correct * peso;
      } else {
        incorrectCount += 1;
        rawScore += scoring.wrong * peso;
      }
    }
  }

  const netScore =
    !scoring.allow_negative && rawScore < 0 ? 0 : Math.round(rawScore * 100) / 100;
  const totalValidAnswered = correctCount + incorrectCount;
  const accuracyPercent =
    totalValidAnswered > 0 ? Math.round((correctCount / totalValidAnswered) * 1000) / 10 : null;

  const pendingTotalCount =
    unreadableCount + unknownKeyCount + statementWarningCount + lowConfidenceCount + unresolvedClassificationsCount;

  return {
    expectedQuestions:
      draft.validation?.expected_questions ??
      draft.booklets[0]?.expected_questions ??
      draft.questions.length,
    extractedQuestions: draft.questions.length,
    answeredCount,
    blankCount,
    notProvidedCount,
    unreadableCount,
    voidCount,
    unknownKeyCount,
    lowConfidenceCount,
    unresolvedClassificationsCount,
    statementWarningCount,
    pendingTotalCount,
    correctCount,
    incorrectCount,
    awardedVoidCount,
    netScore,
    maxPossibleScore: Math.round(maxPossibleScore * 100) / 100,
    accuracyPercent,
  };
}

/**
 * Aplica um caderno especifico de gabarito (`detectedBooklets[code]`) ao rascunho v2.0,
 * atualizando gabarito oficial de cada questao e recalculando validacoes imediatamente.
 */
export function applyBookletKeyToDraft(
  draft: CompactV2ImportPayload,
  bookletItems: Array<{ n: number; answer: string }>,
  bookletCode: string,
  versionType: 'FINAL' | 'PROVISIONAL' = 'FINAL',
): CompactV2ImportPayload {
  const keyMap = new Map<number, { status: string; value: string | null }>();
  for (const item of bookletItems) {
    if (keyMap.has(item.n)) continue;
    const raw = (item.answer ?? '').trim().toUpperCase();
    if (raw.startsWith('ANUL') || raw === 'VOID' || raw === 'X' || raw === '*') {
      keyMap.set(item.n, { status: 'VOID', value: null });
    } else if (/^[A-E]$/.test(raw)) {
      keyMap.set(item.n, {
        status: versionType === 'FINAL' ? 'VALID' : 'PROVISIONAL',
        value: raw,
      });
    } else if (raw === 'C' || raw === 'TRUE') {
      keyMap.set(item.n, { status: versionType, value: 'TRUE' });
    } else if (raw === 'E' || raw === 'FALSE') {
      keyMap.set(item.n, { status: versionType, value: 'FALSE' });
    }
  }

  const nextQuestions = draft.questions.map((q) => {
    const mapped = keyMap.get(q.n);
    if (!mapped) return q;
    return {
      ...q,
      g: {
        ...q.g,
        status: mapped.status,
        value: mapped.value,
      },
    };
  });

  const nextBooklets =
    draft.booklets.length > 0
      ? draft.booklets.map((b, idx) => (idx === 0 ? { ...b, code: bookletCode } : b))
      : draft.booklets;

  return recomputeDraftValidation({
    ...draft,
    booklets: nextBooklets,
    questions: nextQuestions,
  });
}

/**
 * Mescla uma atualizacao vinda do servidor (ex.: lotes de classificacao IA finalizados em background)
 * com o rascunho local em edicao, garantindo que NENHUMA resposta marcada pelo usuario seja perdida.
 */
export function mergeBackgroundJobDraft(
  localDraft: CompactV2ImportPayload,
  serverDraft: CompactV2ImportPayload,
  dirtyUserAnswers: ReadonlySet<number>,
  dirtyOfficialKeys?: ReadonlySet<number>,
  preserveLocalExam?: boolean,
): CompactV2ImportPayload {
  const localByN = new Map(localDraft.questions.map((q) => [q.n, q]));

  const mergedQuestions = serverDraft.questions.map((serverQ) => {
    const localQ = localByN.get(serverQ.n);
    if (!localQ) return serverQ;

    const localHasFilledAnswer =
      localQ.u.status.toUpperCase() === 'ANSWERED' || localQ.u.status.toUpperCase() === 'BLANK';
    const serverHasNoAnswer = serverQ.u.status.toUpperCase() === 'NOT_PROVIDED';

    const keepLocalU =
      dirtyUserAnswers.has(serverQ.n) || (localHasFilledAnswer && serverHasNoAnswer);
    const keepLocalG = dirtyOfficialKeys?.has(serverQ.n) ?? false;

    return {
      ...serverQ,
      u: keepLocalU ? localQ.u : serverQ.u,
      g: keepLocalG ? localQ.g : serverQ.g,
    };
  });

  return recomputeDraftValidation({
    ...serverDraft,
    exam: preserveLocalExam ? localDraft.exam : serverDraft.exam,
    booklets: preserveLocalExam ? localDraft.booklets : serverDraft.booklets,
    questions: mergedQuestions,
  });
}
