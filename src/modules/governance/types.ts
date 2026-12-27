export type NeonStorageStatus = 'OK' | 'WARNING' | 'CRITICAL' | 'UNKNOWN';

export interface GitOpsRecentExamDto {
  id: string;
  examKey: string;
  title: string;
  board: string;
  year: number | null;
  collectedAt: string | null;
  sourceUrl: string | null;
}

export interface PruningCandidatesDto {
  retentionDays: number;
  cutoffIso: string;
  usageEventsCount: number;
  pageAccessEventsCount: number;
  processingJobDraftsCount: number;
  remoteRunsCount: number;
  totalEligible: number;
}

export interface GitOpsHealthSummaryDto {
  neonStorageUsedBytes: number | null;
  neonStorageUsedMb: number | null;
  neonStorageLimitMb: number;
  neonStoragePct: number | null;
  neonStorageStatus: NeonStorageStatus;
  totalExams: number;
  gitopsExamsCount: number;
  lastCollectedAt: string | null;
  totalQbQuestions: number;
  imageRefMaterialsCount: number;
  pendingTaxonomySuggestionsCount: number;
  recentGitOpsExams: GitOpsRecentExamDto[];
  pruningCandidates: PruningCandidatesDto;
}

export interface TelemetryPruneResultDto {
  dryRun: boolean;
  retentionDays: number;
  cutoffIso: string;
  usageEventsDeleted: number;
  pageAccessEventsDeleted: number;
  processingJobDraftsCompacted: number;
  remoteRunsDeleted: number;
  totalAffected: number;
  executedAt: string;
}
