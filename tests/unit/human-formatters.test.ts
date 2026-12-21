import { describe, expect, it } from 'vitest';
import {
  formatAnswerLabel,
  formatExamStatusHuman,
  formatPctHuman,
  formatScoreHuman,
  formatScoringRuleHuman,
  normalizeSubjectDisplayName,
} from '@/lib/human-formatters';

describe('human-formatters (UX simplificada)', () => {
  it('traduz TRUE/FALSE para Certo/Errado e preserva alternativas A-E', () => {
    expect(formatAnswerLabel('TRUE', 'TRUE_FALSE')).toBe('Certo');
    expect(formatAnswerLabel('FALSE', 'TRUE_FALSE')).toBe('Errado');
    expect(formatAnswerLabel('true')).toBe('Certo');
    expect(formatAnswerLabel('false')).toBe('Errado');
    expect(formatAnswerLabel('C', 'TRUE_FALSE')).toBe('Certo');
    expect(formatAnswerLabel('E', 'TRUE_FALSE')).toBe('Errado');
    expect(formatAnswerLabel('A', 'MULTIPLE_CHOICE')).toBe('A');
    expect(formatAnswerLabel('d', 'MULTIPLE_CHOICE')).toBe('D');
    expect(formatAnswerLabel(null)).toBe('—');
  });

  it('normaliza grafia conhecida de Direito Previdenciário sem perder fallback', () => {
    expect(normalizeSubjectDisplayName('Direito previdênciário')).toBe('Direito previdenciário');
    expect(normalizeSubjectDisplayName('Direito Previdênciário')).toBe('Direito Previdenciário');
    expect(normalizeSubjectDisplayName(null)).toBe('Sem matéria definida');
    expect(normalizeSubjectDisplayName('   ')).toBe('Sem matéria definida');
  });

  it('formata regras de pontuação e status em português natural', () => {
    expect(
      formatScoringRuleHuman({
        pointsPerCorrect: 1,
        pointsPerWrong: -1,
        pointsPerBlank: 0,
      }),
    ).toBe('+1 por acerto · -1 por erro');

    expect(formatExamStatusHuman('ANALYZED').label).toBe('Concluída');
    expect(formatExamStatusHuman('DRAFT').label).toBe('Em andamento');
    expect(formatPctHuman(null)).toBe('—');
    expect(formatPctHuman(75.5)).toBe('75,5%');
    expect(formatScoreHuman(null)).toBe('—');
  });
});
