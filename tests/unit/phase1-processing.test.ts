import { describe, expect, it } from 'vitest';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import { parseAnswersText } from '@/modules/processing/answer-text-parser';
import { validateUploadMetadata } from '@/server/storage/types';

describe('Fase 1 — Contrato Canônico v2.0, Parser de Texto e Validação de Upload', () => {
  it('rejeita validation.review_required booleano e exige estritamente arrays', () => {
    const invalid = {
      schema_version: '2.0',
      exam: { title: 'Prova Teste' },
      questions: [
        {
          n: 1,
          t: 'TRUE_FALSE',
          s: 'Enunciado teste completo.',
          g: { status: 'FINAL', value: 'TRUE' },
          u: { status: 'ANSWERED', value: 'TRUE' },
        },
      ],
      validation: {
        expected_questions: 1,
        extracted_questions: 1,
        missing_numbers: [],
        duplicated_numbers: [],
        unresolved_answers: [],
        unresolved_classifications: [],
        review_required: true,
      },
    };

    const parsed = compactV2ImportSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it('parseAnswersText suporta sequência corrida (C/E/-/./_/B)', () => {
    const res = parseAnswersText('CE-.B_ce', 8);
    expect(res.formatDetected).toBe('CONTINUOUS');
    expect(res.errors).toEqual([]);
    expect(res.items).toEqual([
      { n: 1, status: 'ANSWERED', value: 'TRUE' },
      { n: 2, status: 'ANSWERED', value: 'FALSE' },
      { n: 3, status: 'BLANK', value: null },
      { n: 4, status: 'BLANK', value: null },
      { n: 5, status: 'BLANK', value: null },
      { n: 6, status: 'BLANK', value: null },
      { n: 7, status: 'ANSWERED', value: 'TRUE' },
      { n: 8, status: 'ANSWERED', value: 'FALSE' },
    ]);
  });

  it('parseAnswersText suporta formato numerado livre (1C 2E 3- / 4: Certo / 5) Errado)', () => {
    const res = parseAnswersText('1C 2E 3-\n4: Certo\n5) Errado', 6);
    expect(res.formatDetected).toBe('NUMBERED');
    expect(res.errors).toEqual([]);
    expect(res.items).toEqual([
      { n: 1, status: 'ANSWERED', value: 'TRUE' },
      { n: 2, status: 'ANSWERED', value: 'FALSE' },
      { n: 3, status: 'BLANK', value: null },
      { n: 4, status: 'ANSWERED', value: 'TRUE' },
      { n: 5, status: 'ANSWERED', value: 'FALSE' },
      { n: 6, status: 'NOT_PROVIDED', value: null },
    ]);
  });

  it('parseAnswersText reporta erro para token inválido, duplicidade e tamanho divergente', () => {
    const continuousMismatch = parseAnswersText('CEE', 5);
    expect(continuousMismatch.errors.length).toBe(1);

    const invalidToken = parseAnswersText('1X 2C 2E', 5);
    expect(invalidToken.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('valida extensões, MIME types e limites de tamanho de upload', () => {
    expect(() =>
      validateUploadMetadata({
        slot: 'exam',
        fileName: 'prova.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }),
    ).not.toThrow();

    expect(() =>
      validateUploadMetadata({
        slot: 'exam',
        fileName: 'prova.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
      }),
    ).toThrow();

    expect(() =>
      validateUploadMetadata({
        slot: 'omr',
        fileName: 'folha.png',
        mimeType: 'image/png',
        sizeBytes: 512,
      }),
    ).not.toThrow();

    expect(() =>
      validateUploadMetadata({
        slot: 'omr',
        fileName: 'script.exe',
        mimeType: 'application/octet-stream',
        sizeBytes: 100,
      }),
    ).toThrow();
  });
});
