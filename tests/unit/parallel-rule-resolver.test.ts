import { describe, expect, it } from 'vitest';
import {
  resolveScoringRuleWithEditalFallback,
  type PublicEditalLookupProvider,
} from '@/modules/processing/parallel-rule-resolver';
import { localReadingSchema } from '@/modules/processing/parallel-score';

function makeUnseenReading(count = 50) {
  return localReadingSchema.parse({
    id: 'generic:abcdef123456:654321fedcba',
    answers: 'A'.repeat(count),
    choices: 'ABCD',
    mode: 'MULTIPLE_CHOICE',
    provisional: false,
    weights: [],
    page: 1,
    version: '1',
    catalogVerified: false,
    cached: false,
    readMs: 12,
  });
}

describe('Resolvedor automático de regras e retificações (Decisões 8, 13 e 22)', () => {
  it('simula edital ausente e site indisponível sem solicitar ação do usuário (Decisão 13)', async () => {
    const reading = makeUnseenReading(50);

    const missingProvider: PublicEditalLookupProvider = {
      async lookupOfficialRules() {
        return [];
      },
    };
    const missing = await resolveScoringRuleWithEditalFallback({
      reading,
      cargoCode: 'B02',
      editalProvider: missingProvider,
    });
    expect(missing.status).toBe('PENDING_RULE');
    expect(missing.pendingReason).toBe('EDITAL_MISSING');
    expect(missing.rule).toBeNull();
    expect(missing.requiresUserAction).toBe(false);

    const downProvider: PublicEditalLookupProvider = {
      async lookupOfficialRules() {
        throw new Error('ECONNREFUSED banca.gov.br');
      },
    };
    const down = await resolveScoringRuleWithEditalFallback({
      reading,
      cargoCode: 'B02',
      editalProvider: downProvider,
    });
    expect(down.status).toBe('PENDING_RULE');
    expect(down.pendingReason).toBe('SITE_UNAVAILABLE');
    expect(down.rule).toBeNull();
    expect(down.requiresUserAction).toBe(false);
  });

  it('recusa regra de outro cargo (CARGO_MISMATCH) e bloqueia fontes contraditórias (CONFLICTING_SOURCES)', async () => {
    const reading = makeUnseenReading(50);

    const wrongCargoProvider: PublicEditalLookupProvider = {
      async lookupOfficialRules() {
        return [
          {
            contestId: reading.id!,
            cargoCode: 'A01', // outro cargo!
            questionCount: 50,
            pointsPerCorrect: 2,
            pointsPerWrong: 0,
            pointsPerBlank: 0,
            allowNegativeScore: false,
            voidPolicy: 'AWARD_ALL',
            source: { url: 'https://banca.example/edital.pdf', section: 'Item 9.1' },
          },
        ];
      },
    };
    const wrongCargo = await resolveScoringRuleWithEditalFallback({
      reading,
      cargoCode: 'B02',
      editalProvider: wrongCargoProvider,
    });
    expect(wrongCargo.status).toBe('PENDING_RULE');
    expect(wrongCargo.pendingReason).toBe('CARGO_MISMATCH');
    expect(wrongCargo.rule).toBeNull();
    expect(wrongCargo.requiresUserAction).toBe(false);

    const conflictingProvider: PublicEditalLookupProvider = {
      async lookupOfficialRules() {
        return [
          {
            contestId: reading.id!,
            cargoCode: 'B02',
            questionCount: 50,
            pointsPerCorrect: 1,
            pointsPerWrong: 0,
            pointsPerBlank: 0,
            allowNegativeScore: false,
            voidPolicy: 'AWARD_ALL',
            source: { url: 'https://banca.example/edital-a.pdf', section: 'Item 8.1' },
          },
          {
            contestId: reading.id!,
            cargoCode: 'B02',
            questionCount: 50,
            pointsPerCorrect: 2,
            pointsPerWrong: -0.5,
            pointsPerBlank: 0,
            allowNegativeScore: true,
            voidPolicy: 'EXCLUDE_FROM_TOTAL',
            source: { url: 'https://orgao.example/edital-b.pdf', section: 'Item 8.1' },
          },
        ];
      },
    };
    const conflict = await resolveScoringRuleWithEditalFallback({
      reading,
      cargoCode: 'B02',
      editalProvider: conflictingProvider,
    });
    expect(conflict.status).toBe('PENDING_RULE');
    expect(conflict.pendingReason).toBe('CONFLICTING_SOURCES');
    expect(conflict.rule).toBeNull();
    expect(conflict.requiresUserAction).toBe(false);
  });

  it('aplica retificação oficial válida sobre o edital original e preserva a proveniência das duas fontes', async () => {
    const reading = makeUnseenReading(20);
    const provider: PublicEditalLookupProvider = {
      async lookupOfficialRules() {
        return [
          {
            contestId: reading.id!,
            cargoCode: '03',
            questionCount: 20,
            pointsPerCorrect: 5,
            pointsPerWrong: 0,
            pointsPerBlank: 0,
            allowNegativeScore: false,
            voidPolicy: 'AWARD_ALL',
            source: {
              url: 'https://orgao.example/edital-01.pdf',
              section: '7.7.1',
              isRectification: false,
              publishedAt: '2026-08-01',
            },
          },
          {
            contestId: reading.id!,
            cargoCode: '03',
            questionCount: 20,
            pointsPerCorrect: 1,
            pointsPerWrong: 0,
            pointsPerBlank: 0,
            allowNegativeScore: false,
            voidPolicy: 'AWARD_ALL',
            weightRules: [
              { from: 1, to: 10, weight: 4.35 },
              { from: 11, to: 20, weight: 5.65 },
            ],
            source: {
              url: 'https://orgao.example/retificacao-02.pdf',
              section: 'Retificação 02/2026',
              isRectification: true,
              publishedAt: '2026-08-15',
            },
          },
        ];
      },
    };

    const resolved = await resolveScoringRuleWithEditalFallback({
      reading,
      cargoCode: '03',
      editalProvider: provider,
    });
    expect(resolved.status).toBe('RESOLVED_RECTIFICATION');
    expect(resolved.pendingReason).toBeNull();
    expect(resolved.requiresUserAction).toBe(false);
    expect(resolved.rule?.weightRules).toEqual([
      { from: 1, to: 10, weight: 4.35 },
      { from: 11, to: 20, weight: 5.65 },
    ]);
    expect(resolved.sources).toHaveLength(2);
    expect(resolved.sources[1]?.isRectification).toBe(true);
  });

  it('prioriza instruções explícitas da capa sobre outras fontes (Decisão 8)', async () => {
    const reading = makeUnseenReading(40);
    const resolved = await resolveScoringRuleWithEditalFallback({
      reading,
      coverRuleEvidence: {
        pointsPerCorrect: 2.5,
        pointsPerWrong: 0,
        pointsPerBlank: 0,
        allowNegativeScore: false,
        voidPolicy: 'AWARD_ALL',
        evidenceText: 'Cada questão objetiva vale 2,5 pontos.',
      },
    });
    expect(resolved.status).toBe('RESOLVED_COVER');
    expect(resolved.rule?.pointsPerCorrect).toBe(2.5);
    expect(resolved.requiresUserAction).toBe(false);
  });
});
