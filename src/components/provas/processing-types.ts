import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import type {
  AnswerInputMode,
  OmrCropReferenceJson,
  ProcessingJobStatus,
  ProcessingProgressJson,
  ProcessingStorageKeysJson,
} from '@/server/db/schema/processing';

export interface ProcessingJobDto {
  id: string;
  userId: string;
  examId: string | null;
  status: ProcessingJobStatus;
  answerInputMode: AnswerInputMode;
  examFileSha256: string | null;
  keyFileSha256: string | null;
  reusedExamSource: boolean;
  storageKeysJson: ProcessingStorageKeysJson;
  progressJson: ProcessingProgressJson;
  draftPayloadJson: CompactV2ImportPayload | null;
  hasDraft?: boolean;
  omrCropsJson: OmrCropReferenceJson[];
  warningsJson: string[];
  errorLog: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaxonomySuggestionDto {
  id: string;
  jobId: string;
  questionNumber: number;
  suggestedSubject: string;
  suggestedPathJson: string[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'PENDING' | 'APPROVED' | 'MERGED' | 'REJECTED';
}

export interface CanonicalCatalogItemDto {
  id: string;
  subjectId: string;
  subjectName: string;
  topicPath: string[];
  fullPath: string;
}
