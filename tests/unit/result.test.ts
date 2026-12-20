import { describe, expect, it } from 'vitest';
import { err, ok } from '@/lib/result';
import { formatDecimal, formatPercentage } from '@/lib/utils';

describe('lib/result e lib/utils', () => {
  it('constroi envelopes Result padrao para sucesso e erro', () => {
    expect(ok({ count: 10 })).toEqual({ ok: true, data: { count: 10 } });
    expect(
      err('VALIDATION_ERROR', 'Campo invalido', [{ field: 'name', message: 'Obrigatorio' }]),
    ).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Campo invalido',
        details: [{ field: 'name', message: 'Obrigatorio' }],
      },
    });
  });

  it('formata percentuais e decimais em pt-BR e trata null/NaN como travessao', () => {
    expect(formatPercentage(null)).toBe('—');
    expect(formatPercentage(Number.NaN)).toBe('—');
    expect(formatPercentage(66.666)).toBe('66,67%');
    expect(formatDecimal(null)).toBe('—');
    expect(formatDecimal(7.5)).toBe('7,50');
  });
});
