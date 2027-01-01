export const PENDING_EXAM_STATEMENT = 'Enunciado pendente de conferência.';

type Alternatives = Array<[string, string | null]> | null | undefined;

export function inferExamOptionKeys(questions: Array<{ alternatives?: Alternatives }>): string[] {
  const counts = new Map<string, number>();
  for (const { alternatives } of questions) {
    const keys = alternatives?.map(([key]) => key).join('');
    if (keys && /^(?:ABCD|ABCDE)$/.test(keys) && alternatives?.every(([, text]) => text?.trim())) {
      counts.set(keys, (counts.get(keys) ?? 0) + 1);
    }
  }
  const [mostCommon, second] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return mostCommon && mostCommon[1] > (second?.[1] ?? 0) ? [...mostCommon[0]] : [];
}

export function hasReviewedExamQuestion(
  statement: string,
  alternatives: Alternatives,
  requiredKeys: string[],
): boolean {
  return (
    statement.trim().length >= 5 &&
    statement.trim() !== PENDING_EXAM_STATEMENT &&
    (requiredKeys.length === 0 ||
      (alternatives?.length === requiredKeys.length &&
        alternatives.every(
          ([key, text], index) => key === requiredKeys[index] && Boolean(text?.trim()),
        )))
  );
}
