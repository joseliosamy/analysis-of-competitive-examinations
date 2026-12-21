import type { CutoffComparisonResult } from './simulation-rules';

export type CompetitivenessBand = 'ABOVE' | 'NEAR' | 'BELOW' | 'INCOMPATIBLE';

export type RankingSortOption =
  'most_competitive' | 'lowest_cutoff' | 'most_recent' | 'alphabetical';

export interface SimplifiedLocality {
  primary: string;
  subtitle: string | null;
}

export interface RankedLocalityCutoffItem {
  id: string;
  contestId: string;
  contestName: string;
  institution: string;
  examYear: number;
  roleName: string;
  localityPrimary: string;
  localitySubtitle: string | null;
  localityRaw: string;
  modalityName: string;
  observationType: CutoffComparisonResult['observation']['observationType'];
  stageName: string;
  referenceScore: number;
  maxScore: number | null;
  pointDifference: number | null;
  applicableVacancies: number | null;
  verificationStatus: CutoffComparisonResult['observation']['verificationStatus'];
  sourceTitle: string | null;
  sourceUrl: string | null;
  band: CompetitivenessBand;
}

export interface EliminationCriterionItem {
  id: string;
  contestName: string;
  examYear: number;
  stageName: string;
  scoreValue: number;
  maxScore: number | null;
  pointDifference: number | null;
  isAchieved: boolean | null;
  isPartialBlock: boolean;
}

export interface CutoffRankingView {
  items: RankedLocalityCutoffItem[];
  counts: {
    above: number;
    near: number;
    below: number;
    total: number;
  };
  generalMinimums: EliminationCriterionItem[];
  partialBlockMinimums: EliminationCriterionItem[];
  nearMarginPoints: number;
  availableYears: number[];
}

/**
 * Simplifica prefixos repetitivos (ex.: "Gerência Executiva do INSS — Campinas/SP")
 * mantendo o texto original como subtítulo discreto.
 */
export function simplifyLocalityLabel(rawName: string): SimplifiedLocality {
  const trimmed = rawName.trim();
  const dashMatch = /^(Gerência Executiva[^—–-]*?)\s*[—–-]\s*(.+)$/i.exec(trimmed);
  if (dashMatch && dashMatch[1] && dashMatch[2]) {
    return {
      primary: dashMatch[2].trim(),
      subtitle: dashMatch[1].trim(),
    };
  }
  const gexMatch = /^(GEX)\s+(.+)$/i.exec(trimmed);
  if (gexMatch && gexMatch[2]) {
    return {
      primary: gexMatch[2].trim(),
      subtitle: 'Gerência Executiva',
    };
  }
  return { primary: trimmed, subtitle: null };
}

/**
 * Margem documentada para faixa "Próximo da referência":
 * 10% da escala máxima da prova (ou 10 pts quando a escala não estiver informada).
 */
export function computeNearMarginPoints(userMaxScore: number | null): number {
  if (userMaxScore !== null && Number.isFinite(userMaxScore) && userMaxScore > 0) {
    return Math.round(userMaxScore * 0.1 * 100) / 100;
  }
  return 10;
}

export function classifyCompetitiveness(
  pointDifference: number | null,
  nearMarginPoints: number,
): CompetitivenessBand {
  if (pointDifference === null || !Number.isFinite(pointDifference)) {
    return 'INCOMPATIBLE';
  }
  if (pointDifference >= 0) return 'ABOVE';
  if (pointDifference >= -nearMarginPoints) return 'NEAR';
  return 'BELOW';
}

export function buildCutoffRankingView(params: {
  comparisons: CutoffComparisonResult[];
  userMaxScore: number | null;
  sortBy?: RankingSortOption;
  bandFilter?: 'ALL' | 'ABOVE' | 'NEAR';
  yearFilter?: number | null;
  localityQuery?: string;
  modalityFilter?: string;
  observationTypeFilter?: string;
}): CutoffRankingView {
  const nearMarginPoints = computeNearMarginPoints(params.userMaxScore);
  const sortBy = params.sortBy ?? 'most_competitive';
  const bandFilter = params.bandFilter ?? 'ALL';
  const yearFilter = params.yearFilter ?? null;
  const localityQuery = (params.localityQuery ?? '').trim().toLowerCase();
  const modalityFilter = (params.modalityFilter ?? '').trim();
  const observationTypeFilter = (params.observationTypeFilter ?? '').trim();

  const generalMinimums: EliminationCriterionItem[] = [];
  const partialBlockMinimums: EliminationCriterionItem[] = [];
  const allRanked: RankedLocalityCutoffItem[] = [];
  const yearsSet = new Set<number>();

  for (const comp of params.comparisons) {
    const obs = comp.observation;
    if (obs.scoreValue === null || obs.dataAvailabilityStatus === 'NOT_RESEARCHED') {
      continue;
    }

    // Separa estritamente Nota Minima Eliminatoria da lista de localidades
    if (obs.observationType === 'MINIMUM_PASSING_SCORE') {
      const isPartial = comp.pointDifference === null;
      const criterion: EliminationCriterionItem = {
        id: obs.id,
        contestName: obs.contestName,
        examYear: obs.examYear,
        stageName: obs.stageName,
        scoreValue: obs.scoreValue,
        maxScore: obs.maxScore,
        pointDifference: comp.pointDifference,
        isAchieved: comp.pointDifference !== null ? comp.pointDifference >= 0 : null,
        isPartialBlock: isPartial,
      };
      if (isPartial) {
        partialBlockMinimums.push(criterion);
      } else {
        generalMinimums.push(criterion);
      }
      continue;
    }

    yearsSet.add(obs.examYear);

    if (yearFilter !== null && obs.examYear !== yearFilter) continue;
    if (modalityFilter && obs.modalityName !== modalityFilter) continue;
    if (observationTypeFilter && obs.observationType !== observationTypeFilter) continue;

    const simplified = simplifyLocalityLabel(obs.localityName);
    if (
      localityQuery &&
      !simplified.primary.toLowerCase().includes(localityQuery) &&
      !obs.localityName.toLowerCase().includes(localityQuery)
    ) {
      continue;
    }

    const band = classifyCompetitiveness(comp.pointDifference, nearMarginPoints);

    allRanked.push({
      id: obs.id,
      contestId: obs.contestId,
      contestName: obs.contestName,
      institution: obs.institution,
      examYear: obs.examYear,
      roleName: obs.roleName,
      localityPrimary: simplified.primary,
      localitySubtitle: simplified.subtitle,
      localityRaw: obs.localityName,
      modalityName: obs.modalityName,
      observationType: obs.observationType,
      stageName: obs.stageName,
      referenceScore: obs.scoreValue,
      maxScore: obs.maxScore,
      pointDifference: comp.pointDifference,
      applicableVacancies: obs.applicableVacancies,
      verificationStatus: obs.verificationStatus,
      sourceTitle: obs.sourceTitle,
      sourceUrl: obs.sourceUrl,
      band,
    });
  }

  const counts = {
    above: allRanked.filter((i) => i.band === 'ABOVE').length,
    near: allRanked.filter((i) => i.band === 'NEAR').length,
    below: allRanked.filter((i) => i.band === 'BELOW').length,
    total: allRanked.length,
  };

  const filtered = allRanked.filter((item) => {
    if (bandFilter === 'ABOVE') return item.band === 'ABOVE';
    if (bandFilter === 'NEAR') return item.band === 'NEAR';
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === 'lowest_cutoff') {
      return a.referenceScore - b.referenceScore;
    }
    if (sortBy === 'most_recent') {
      if (b.examYear !== a.examYear) return b.examYear - a.examYear;
      return (b.pointDifference ?? -9999) - (a.pointDifference ?? -9999);
    }
    if (sortBy === 'alphabetical') {
      return a.localityPrimary.localeCompare(b.localityPrimary, 'pt-BR');
    }
    // Padrao: mais competitivas primeiro (maior diferenca positiva / menor distancia do corte)
    const diffA = a.pointDifference ?? -9999;
    const diffB = b.pointDifference ?? -9999;
    if (diffB !== diffA) return diffB - diffA;
    return b.examYear - a.examYear;
  });

  return {
    items: filtered,
    counts,
    generalMinimums,
    partialBlockMinimums,
    nearMarginPoints,
    availableYears: Array.from(yearsSet).sort((a, b) => b - a),
  };
}
