import { describe, expect, it } from 'vitest';
import { parseAnswersText } from '@/modules/processing/answer-text-parser';

describe('Fase 4.1 — parseAnswersText (SINGLE_CHOICE e regressão TRUE_FALSE)', () => {
  it('interpreta sequência corrida A–E mantendo B como alternativa válida (não branco)', () => {
    const res = parseAnswersText('ABECD-A', 7, { questionType: 'SINGLE_CHOICE' });
    expect(res.formatDetected).toBe('CONTINUOUS');
    expect(res.errors).toEqual([]);
    expect(res.items).toEqual([
      { n: 1, status: 'ANSWERED', value: 'A' },
      { n: 2, status: 'ANSWERED', value: 'B' },
      { n: 3, status: 'ANSWERED', value: 'E' },
      { n: 4, status: 'ANSWERED', value: 'C' },
      { n: 5, status: 'ANSWERED', value: 'D' },
      { n: 6, status: 'BLANK', value: null },
      { n: 7, status: 'ANSWERED', value: 'A' },
    ]);
  });

  it('interpreta formato numerado livre em múltipla escolha e sinaliza letras inválidas', () => {
    const res = parseAnswersText('1A 2D 3- 4: E 5Z', 5, { questionType: 'SINGLE_CHOICE' });
    expect(res.formatDetected).toBe('NUMBERED');
    expect(res.items[0]).toEqual({ n: 1, status: 'ANSWERED', value: 'A' });
    expect(res.items[1]).toEqual({ n: 2, status: 'ANSWERED', value: 'D' });
    expect(res.items[2]).toEqual({ n: 3, status: 'BLANK', value: null });
    expect(res.items[3]).toEqual({ n: 4, status: 'ANSWERED', value: 'E' });
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0]).toContain('Z');
  });

  it('mantém regressão TRUE_FALSE: B é branco e C/E viram TRUE/FALSE', () => {
    const res = parseAnswersText('CEB-', 4);
    expect(res.formatDetected).toBe('CONTINUOUS');
    expect(res.errors).toEqual([]);
    expect(res.items).toEqual([
      { n: 1, status: 'ANSWERED', value: 'TRUE' },
      { n: 2, status: 'ANSWERED', value: 'FALSE' },
      { n: 3, status: 'BLANK', value: null },
      { n: 4, status: 'BLANK', value: null },
    ]);
  });
});
