import { points } from '../fixtures/parallel-points';
import { describe, expect, it } from 'vitest';
import reference from '../../services/extractor/tests/corpus_keys.json';
import { gradeLocal, localReadingSchema, readMarks } from '@/modules/processing/parallel-score';
import { resolveLocalRule } from '@/modules/processing/parallel-rules';

it('aplica o edital da Enfermagem IADES apenas aos metadados do concurso correspondente', () => {
  const reading = localReadingSchema.parse({
    id: 'generic:exame:gabarito',
    answers: 'A'.repeat(60),
    choices: 'ABCDE',
    mode: 'MULTIPLE_CHOICE',
    weights: [],
    provisional: false,
    page: 1,
    version: 'A',
    cached: false,
    readMs: 0,
    metadata: {
      institution: 'Prefeitura de São Paulo',
      role: 'Enfermagem',
      board: 'IADES',
      examYear: 2022,
      originalExamDate: '27/11/2022',
      disciplines: [
        { name: 'Língua Portuguesa', from: 1, to: 10 },
        { name: 'Políticas Públicas de Saúde', from: 11, to: 20 },
        { name: 'Conhecimentos Específicos', from: 21, to: 60 },
      ],
    },
  });
  const profile = resolveLocalRule(reading);
  expect(profile?.sources[0]?.url).toContain('iades.com.br');
  expect(gradeLocal(reading, 'A'.repeat(20) + '-'.repeat(40), profile?.rule).score).toBe(20);
  expect(gradeLocal(reading, '-'.repeat(20) + 'A'.repeat(40), profile?.rule).score).toBe(80);
  expect(
    resolveLocalRule({
      ...reading,
      metadata: { ...reading.metadata, originalExamDate: '27/11/2023' },
    }),
  ).toBeNull();
});

describe('Respostas pessoais', () => {
  it('distingue ausência de marcação, em branco e pendência', () => {
    expect(readMarks('03: b; 1 -; 4 ?', 4, 'ABCD')).toEqual(['-', '?', 'B', '?']);
    expect(readMarks('1-C 2 E', 2, 'CE')).toEqual(['C', 'E']);
    expect(readMarks('1 ! 2 A 3 - 4 ?', 4, 'ABCD')).toEqual(['!', 'A', '-', '?']);
  });
  it('trata dupla marcação claramente visível (!) como erro pela regra da prova, não como pendência', () => {
    const reading = localReadingSchema.parse({
      id: '2026-ifal-exame-selecao-tecnico-integrado-tipo-1',
      answers: 'ABCD',
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      weights: [],
      provisional: false,
      page: 1,
      version: '1',
      cached: false,
      readMs: 0,
    });
    const res = gradeLocal(reading, 'A!C-', {
      pointsPerCorrect: 1,
      pointsPerWrong: -0.5,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: true,
    });
    expect(res.correct).toBe(2);
    expect(res.wrong).toBe(1);
    expect(res.blank).toBe(1);
    expect(res.pending).toBe(0);
    expect(res.doubleMarks).toBe(1);
    expect(res.score).toBe(1.5);
  });
  it.each(['1 A 1 B', '5 A', '0 A', 'AABCX', '1 Z', '1 B 2', 'AAB', '1 E', 'A 2 B'])(
    'recusa %s',
    (input) => {
      expect(() => readMarks(input, 4, 'ABCD')).toThrow();
    },
  );
});

for (const id of Object.keys(reference) as (keyof typeof reference)[]) {
  it('confere a pontuação ou a pendência de ' + id, () => {
    const answers = reference[id];
    const ce = id.startsWith('2025-inss');
    const reading = localReadingSchema.parse({
      id,
      answers,
      choices: ce ? 'CE' : 'ABCDE',
      mode: ce ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
      weights: [],
      provisional: false,
      page: 1,
      version: '',
      cached: false,
      readMs: 0,
    });
    const rule = resolveLocalRule(reading)?.rule;
    const expected = points[id];
    const simulate = (marks: string) => gradeLocal(reading, marks, rule);
    const correct = answers.replaceAll('X', ce ? 'C' : 'A');
    if (id === '2026-artesp-agente-fiscalizacao-transporte') {
      expect(simulate(correct.slice(0, 10) + '-'.repeat(10)).score).toBe(43.5);
      expect(simulate('-'.repeat(10) + correct.slice(10)).score).toBe(56.5);
    }
    if (id === '2013-tj-sp-escrevente-tecnico-judiciario') {
      for (const [start, end] of [
        [0, 30],
        [30, 42],
        [42, 80],
      ] as const) {
        const oneSection = [...correct].map((c, i) => (i >= start && i < end ? c : '-')).join('');
        expect(simulate(oneSection).score).toBeCloseTo(10 / 3, 10);
      }
    }
    expect(simulate(correct)).toMatchObject({
      accuracy: 100,
      wrong: 0,
      score: expected?.[0] ?? null,
      possible: expected?.[0] ?? null,
    });
    expect(simulate('-'.repeat(answers.length)).score).toBe(expected?.[1] ?? null);
    const opposite = [...correct].map((c) => (c === 'C' ? 'E' : 'C')).join('');
    expect(simulate(opposite).score).toBe(expected?.[1] ?? null);
    const first = answers.search(/[^X]/);
    const last = answers.replace(/X+$/, '').length - 1;
    expect(
      simulate([...correct].map((v, i) => (i === first || i === last ? v : '-')).join('')).score,
    ).toBe(expected?.[2] ?? null);
    expect(simulate('?'.repeat(answers.length)).score).toBeNull();
    expect(() => gradeLocal({ ...reading, id: null }, correct, rule)).toThrow();
    expect(resolveLocalRule({ ...reading, answers: answers.slice(1) })).toBeNull();
  });
}

describe('Auditoria de transições de blocos, cartões mistos e versões (Seção 7.2 / Seção 8)', () => {
  function buildReading(id: keyof typeof reference) {
    const answers = reference[id];
    const ce = id.startsWith('2025-inss');
    return localReadingSchema.parse({
      id,
      answers,
      choices: ce ? 'CE' : 'ABCDE',
      mode: ce ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
      weights: [],
      provisional: false,
      page: 1,
      version: '',
      cached: false,
      readMs: 0,
    });
  }

  function missOnly(answers: string, questionNumber: number, choices: string) {
    return [...answers]
      .map((ans, idx) => {
        if (idx + 1 !== questionNumber) return ans === 'X' ? choices[0]! : ans;
        const wrong = [...choices].find((c) => c !== ans) ?? 'A';
        return wrong;
      })
      .join('');
  }

  it.each([
    // [id, qBefore, deltaBefore, qAfter, deltaAfter]
    ['2026-artesp-agente-fiscalizacao-transporte', 10, 4.35, 11, 5.65],
    ['2010-mpe-rn-agente-administrativo', 20, 0.125, 21, 0.25],
    ['2013-tj-sp-escrevente-tecnico-judiciario', 30, 38 / 342, 31, 95 / 342],
    ['2013-tj-sp-escrevente-tecnico-judiciario', 42, 95 / 342, 43, 30 / 342],
    ['2023-banco-do-brasil-agente-comercial-prova-a-gab1', 10, 1.5, 11, 1],
    ['2023-banco-do-brasil-agente-comercial-prova-a-gab1', 15, 1, 16, 1.5],
    ['2023-banco-do-brasil-agente-comercial-prova-a-gab1', 20, 1.5, 21, 1],
    ['2023-banco-do-brasil-agente-comercial-prova-a-gab1', 25, 1, 26, 1.5],
    ['2014-pc-se-agente-policia-judiciaria', 40, 1, 41, 1.5],
    ['2013-pm-to-soldado-policia-militar', 20, 2, 21, 1],
    ['2026-al-rs-administracao', 10, 5, 11, 3],
    ['2026-al-rs-administracao', 20, 3, 21, 2],
    ['2014-ministerio-fazenda-assistente-tecnico-adm', 30, 2, 31, 1],
    ['2014-ministerio-fazenda-assistente-tecnico-adm', 50, 1, 51, 2],
    ['2017-pm-go-aspirante-policia-militar', 15, 1, 16, 2],
    ['2013-anvisa-tecnico-administrativo-area-1', 40, 1, 41, 1.5],
    ['2009-sejuc-rn-agente-penitenciario', 5, 1, 6, 2],
    ['2009-sejuc-rn-agente-penitenciario', 15, 2, 16, 1],
    ['2009-sejuc-rn-agente-penitenciario', 20, 1, 21, 2],
    ['2009-sejuc-rn-agente-penitenciario', 30, 2, 31, 1],
    ['2009-sejuc-rn-agente-penitenciario', 40, 1, 41, 1.5],
    ['2009-sejuc-rn-agente-penitenciario', 50, 1.5, 51, 2.5],
    ['2010-ibge-recenseador-prova-branca-gab1', 5, 1, 6, 2],
    ['2010-ibge-recenseador-prova-branca-gab1', 10, 2, 11, 1.5],
    ['2010-ibge-recenseador-prova-branca-gab1', 15, 1.5, 16, 2.5],
    ['2010-ibge-recenseador-prova-branca-gab1', 20, 2.5, 21, 1],
    ['2010-ibge-recenseador-prova-branca-gab1', 25, 1, 26, 2],
    ['2010-ibge-recenseador-prova-branca-gab1', 30, 2, 31, 1],
    ['2010-ibge-recenseador-prova-branca-gab1', 35, 1, 36, 2],
    ['2010-ibge-recenseador-prova-branca-gab1', 40, 2, 41, 3],
    ['2010-ibge-recenseador-prova-branca-gab1', 45, 3, 46, 4],
    ['2022-campinas-agente-educacao-infantil-v4', 10, 2, 11, 1],
    ['2022-campinas-agente-educacao-infantil-v4', 20, 1, 21, 2],
  ] as const)(
    'verifica peso exato na fronteira entre blocos de %s (Q%i vs Q%i)',
    (id, qBefore, deltaBefore, qAfter, deltaAfter) => {
      const reading = buildReading(id);
      const rule = resolveLocalRule(reading)!.rule;
      const maxScore = points[id][0];
      // Skip assertion if the boundary question itself was voided
      if (reading.answers[qBefore - 1] !== 'X') {
        const resBefore = gradeLocal(
          reading,
          missOnly(reading.answers, qBefore, reading.choices),
          rule,
        );
        expect(resBefore.score).toBeCloseTo(maxScore - deltaBefore, 8);
      }
      if (reading.answers[qAfter - 1] !== 'X') {
        const resAfter = gradeLocal(
          reading,
          missOnly(reading.answers, qAfter, reading.choices),
          rule,
        );
        expect(resAfter.score).toBeCloseTo(maxScore - deltaAfter, 8);
      }
    },
  );

  it('calcula cartões mistos com precisão independente (SES-PE 2026.2, TJSP 2013/2014 e MPE-RN)', () => {
    // SES-PE 2026.2: 98 valid items (Q85 & Q98 voided), 1.020 pts each -> 49 correct + 49 wrong = 49.98
    const sesPe = buildReading('2026-ses-pe-residencia-medica-grupo-01');
    const sesRule = resolveLocalRule(sesPe)!.rule;
    let validIdx = 0;
    const sesHalf = [...sesPe.answers]
      .map((ans) => {
        if (ans === 'X') return '-';
        validIdx++;
        if (validIdx <= 49) return ans;
        return ans === 'A' ? 'B' : 'A';
      })
      .join('');
    const sesOut = gradeLocal(sesPe, sesHalf, sesRule);
    expect(sesOut.void).toBe(2);
    expect(sesOut.correct).toBe(49);
    expect(sesOut.wrong).toBe(49);
    expect(sesOut.accuracy).toBe(50);
    expect(sesOut.score).toBeCloseTo(49 * 1.02, 6);
    expect(sesOut.possible).toBeCloseTo(99.96, 6);

    // TJSP 2013: 15/30 Portuguese (=5.0) + 6/12 General (=5.0) + 19/38 Law (=5.0) -> exact mean 5.0
    const tjsp13 = buildReading('2013-tj-sp-escrevente-tecnico-judiciario');
    const tjsp13Rule = resolveLocalRule(tjsp13)!.rule;
    const tjsp13Half = [...tjsp13.answers]
      .map((ans, idx) => {
        const q = idx + 1;
        const keep = q <= 15 || (q >= 31 && q <= 36) || (q >= 43 && q <= 61);
        return keep ? ans : '-';
      })
      .join('');
    expect(gradeLocal(tjsp13, tjsp13Half, tjsp13Rule).score).toBeCloseTo(5, 10);

    // TJSP 2014: 73 correct + 17 wrong + 10 blank -> 7.3 / 10
    const tjsp14 = buildReading('2014-tj-sp-escrevente-tecnico-judiciario');
    const tjsp14Rule = resolveLocalRule(tjsp14)!.rule;
    const tjsp14Mixed = [...tjsp14.answers]
      .map((ans, idx) => (idx < 73 ? ans : idx < 90 ? (ans === 'A' ? 'B' : 'A') : '-'))
      .join('');
    const tjsp14Out = gradeLocal(tjsp14, tjsp14Mixed, tjsp14Rule);
    expect(tjsp14Out.score).toBeCloseTo(7.3, 10);
    expect(tjsp14Out.blank).toBe(10);
    expect(tjsp14Out.wrong).toBe(17);

    // MPE-RN: 10/20 CG (=5.0 * 1/4 = 1.25) + 20/30 CE (=20*0.25 = 5.0) -> exact 6.25 / 10
    const mpe = buildReading('2010-mpe-rn-agente-administrativo');
    const mpeRule = resolveLocalRule(mpe)!.rule;
    const mpeMixed = [...mpe.answers]
      .map((ans, idx) => (idx < 10 || (idx >= 20 && idx < 40) ? ans : '-'))
      .join('');
    expect(gradeLocal(mpe, mpeMixed, mpeRule).score).toBeCloseTo(6.25, 10);
  });

  it('mantém indicadores parciais (Decisão 13 e Decisão 25) sem inventar nota oficial quando há pendências', () => {
    const tjsp14 = buildReading('2014-tj-sp-escrevente-tecnico-judiciario');
    const rule = resolveLocalRule(tjsp14)!.rule;
    // 49 correct, 49 wrong, 2 pending -> 50% accuracy over 98 valid, score = null
    const partial = [...tjsp14.answers]
      .map((ans, idx) => (idx < 49 ? ans : idx < 98 ? (ans === 'A' ? 'B' : 'A') : '?'))
      .join('');
    const partialRes = gradeLocal(tjsp14, partial, rule);
    expect(partialRes.correct).toBe(49);
    expect(partialRes.wrong).toBe(49);
    expect(partialRes.pending).toBe(2);
    expect(partialRes.accuracy).toBe(50);
    expect(partialRes.score).toBeNull();

    // Confirming the 2 pending marks as correct -> 51% accuracy over 100, score = 5.1
    const confirmed = [...tjsp14.answers]
      .map((ans, idx) => (idx < 49 || idx >= 98 ? ans : ans === 'A' ? 'B' : 'A'))
      .join('');
    const confirmedRes = gradeLocal(tjsp14, confirmed, rule);
    expect(confirmedRes.pending).toBe(0);
    expect(confirmedRes.accuracy).toBe(51);
    expect(confirmedRes.score).toBeCloseTo(5.1, 10);
  });
});
