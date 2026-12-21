import { describe, expect, it } from 'vitest';
import {
  buildCutoffRankingView,
  simplifyLocalityLabel,
} from '@/modules/cutoff-simulator/ranking-view';
import type { CutoffComparisonResult } from '@/modules/cutoff-simulator/simulation-rules';

function makeComparison(
  overrides: Partial<CutoffComparisonResult['observation']> & {
    pointDifference?: number | null;
  },
): CutoffComparisonResult {
  const { pointDifference = 0, ...obsOverrides } = overrides;
  return {
    observation: {
      id: 'obs-1',
      contestId: 'c-1',
      contestName: 'INSS 2022',
      institution: 'INSS',
      board: 'Cebraspe',
      examYear: 2022,
      roleId: 'r-1',
      roleName: 'Técnico do Seguro Social',
      specialty: null,
      localityId: 'l-1',
      localityName: 'Gerência Executiva do INSS — Campinas/SP',
      scopeLevel: 'ASSIGNMENT_LOCALITY',
      applicationCitiesNote: null,
      modalityId: 'm-1',
      modalityCode: 'AMPLA',
      modalityName: 'Ampla Concorrência',
      observationType: 'IMMEDIATE_VACANCIES_CUTOFF',
      stageName: 'Resultado Final',
      scoreScope: 'OBJECTIVE',
      scoreValue: 57,
      maxScore: 120,
      rankPosition: null,
      applicableVacancies: 5,
      publishedAt: null,
      eventDate: null,
      verificationStatus: 'SECONDARY',
      dataAvailabilityStatus: 'VERIFIED_AVAILABLE',
      sourceTitle: 'Fonte',
      sourceUrl: 'https://exemplo.gov.br',
      sourceCategory: 'SECONDARY',
      ...obsOverrides,
    },
    matchLevel: 'PARTIAL',
    matchReasons: [],
    pointDifference,
    relation: pointDifference !== null && pointDifference >= 0 ? 'ABOVE' : 'BELOW',
    objectiveInterpretation: '',
  };
}

describe('cutoff ranking-view (Notas de Corte unificada)', () => {
  it('simplifica prefixo Gerência Executiva preservando subtítulo', () => {
    expect(simplifyLocalityLabel('Gerência Executiva do INSS — Campinas/SP')).toEqual({
      primary: 'Campinas/SP',
      subtitle: 'Gerência Executiva do INSS',
    });
    expect(simplifyLocalityLabel('Brasília/DF')).toEqual({
      primary: 'Brasília/DF',
      subtitle: null,
    });
  });

  it('separa mínimos eliminatórios das localidades e ordena Campinas (+5), Osasco (-4), Guarulhos (-7) no topo', () => {
    const view = buildCutoffRankingView({
      userMaxScore: 120,
      comparisons: [
        makeComparison({
          id: 'min-geral',
          contestName: 'INSS 2016',
          examYear: 2016,
          observationType: 'MINIMUM_PASSING_SCORE',
          scoreValue: 36,
          pointDifference: 26,
        }),
        makeComparison({
          id: 'min-bloco',
          contestName: 'INSS 2016',
          examYear: 2016,
          observationType: 'MINIMUM_PASSING_SCORE',
          scoreValue: 10,
          pointDifference: null,
        }),
        makeComparison({
          id: 'guarulhos',
          localityName: 'Gerência Executiva do INSS — Guarulhos/SP',
          scoreValue: 69,
          pointDifference: -7,
        }),
        makeComparison({
          id: 'campinas',
          localityName: 'Gerência Executiva do INSS — Campinas/SP',
          scoreValue: 57,
          pointDifference: 5,
        }),
        makeComparison({
          id: 'osasco',
          localityName: 'Gerência Executiva do INSS — Osasco/SP',
          scoreValue: 66,
          pointDifference: -4,
        }),
        makeComparison({
          id: 'bh-2016',
          contestName: 'INSS 2016',
          examYear: 2016,
          localityName: 'Belo Horizonte/MG',
          scoreValue: 101,
          pointDifference: -39,
        }),
      ],
    });

    // Minimos eliminatorios removidos da lista de localidades
    expect(view.generalMinimums).toHaveLength(1);
    expect(view.generalMinimums[0]?.isAchieved).toBe(true);
    expect(view.partialBlockMinimums).toHaveLength(1);

    // Ranking ordenado por maior competitividade
    expect(view.items.map((i) => i.localityPrimary)).toEqual([
      'Campinas/SP',
      'Osasco/SP',
      'Guarulhos/SP',
      'Belo Horizonte/MG',
    ]);
    expect(view.counts).toEqual({ above: 1, near: 2, below: 1, total: 4 });
    expect(view.availableYears).toEqual([2022, 2016]);
  });
});
