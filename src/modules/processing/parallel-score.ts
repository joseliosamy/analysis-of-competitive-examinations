import { z } from 'zod';
import { evaluateExamQuestions, type ScoringRuleConfig } from '../assessment/engine';

export const localReadingSchema = z
  .object({
    id: z.string().min(1).nullable(),
    answers: z.string().regex(/^[ABCDEX]{1,300}$/),
    choices: z.enum(['CE', 'ABCD', 'ABCDE']),
    mode: z.enum(['TRUE_FALSE', 'MULTIPLE_CHOICE']),
    provisional: z.boolean(),
    weights: z.array(z.number().positive()).max(300),
    page: z.number().int().positive(),
    version: z.string(),
    catalogVerified: z.boolean().default(true),
    cached: z.boolean(),
    readMs: z.number().nonnegative(),
  })
  .refine(
    (r) =>
      (r.mode === 'TRUE_FALSE') === (r.choices === 'CE') &&
      (!r.weights.length || r.weights.length === r.answers.length) &&
      [...r.answers].every((v) => v === 'X' || r.choices.includes(v)),
    'Gabarito incompatível com o cartão.',
  );

export type LocalReading = z.infer<typeof localReadingSchema>;

// A missing mark is pending (?). A dash (-) is explicitly blank. An exclamation (!) is a clearly visible double mark.
export function readMarks(input: string, total: number, choices: string): string[] {
  const text = input.trim().toUpperCase();
  const marks = Array<string>(total).fill('?');
  if (/\d/.test(text)) {
    const seen = new Set<number>();
    const residue = text.replace(
      /(\d{1,3})\s*[.):=-]?\s*([A-E?!-])(?=$|[\s,;])/g,
      (_, n: string, v: string) => {
        const index = Number(n) - 1;
        if (index < 0 || index >= total || seen.has(index))
          throw new Error('Numeração inválida ou repetida.');
        seen.add(index);
        marks[index] = v;
        return '';
      },
    );
    if (residue.replace(/[\s,;]+/g, '')) throw new Error('Resposta numerada inválida.');
  } else {
    const compact = text.replace(/[\s,;]+/g, '');
    if (compact.length !== total)
      throw new Error('Quantidade incorreta. Use - para branco e ? para pendente.');
    marks.splice(0, total, ...compact);
  }
  if (marks.some((v) => !choices.includes(v) && !['-', '?', '!'].includes(v))) {
    throw new Error('Marcação fora das alternativas permitidas.');
  }
  return marks;
}

export function gradeLocal(
  reading: LocalReading,
  text: string,
  rule?: ScoringRuleConfig & { divisor?: number },
) {
  if (!reading.id)
    throw new Error('A correspondência entre o caderno e o gabarito ainda não foi validada.');
  const marks = readMarks(text, reading.answers.length, reading.choices);
  let doubleMarks = 0;
  const evaluation = evaluateExamQuestions(
    [...reading.answers].map((value, index) => {
      const mark = marks[index];
      const isDoubleMark = mark === '!';
      if (isDoubleMark) doubleMarks++;
      const marked = Boolean(mark && reading.choices.includes(mark));
      // Clearly visible double mark is NOT an unreadable pending mark: it invalidates the item (INCORRECT unless void).
      const doubleMarkWrongChoice =
        [...reading.choices].find((opt) => opt !== value) ?? reading.choices[0] ?? 'A';
      return {
        id: String(index + 1),
        questionNumber: index + 1,
        questionType: reading.mode,
        validOptionKeys: [...reading.choices],
        answerState: marked || isDoubleMark ? 'ANSWERED' : mark === '-' ? 'BLANK' : 'MISSING',
        selectedAnswer: marked ? (mark ?? null) : isDoubleMark ? doubleMarkWrongChoice : null,
        officialAnswer: value === 'X' ? null : value,
        isVoid: value === 'X',
        weight: reading.weights[index],
      };
    }),
    rule ?? {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: false,
    },
  );
  const s = evaluation.summary;
  const divisor = rule?.divisor ?? 1;
  return {
    correct: s.correctCount,
    wrong: s.incorrectCount,
    blank: s.blankCount,
    void: s.voidCount,
    pending: s.pendingCount,
    doubleMarks,
    accuracy: s.overallAccuracyPct,
    score: rule && !s.pendingCount ? Number(s.netScoreExact) / divisor : null,
    possible: rule && !s.pendingCount ? Number(s.maxPossibleScoreExact) / divisor : null,
    outcomes: evaluation.questions.map((q) => q.outcome),
  };
}
