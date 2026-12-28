export type PlayerQuestionStatus = 'UNSOLVED' | 'CORRECT' | 'INCORRECT' | 'VOID';

export interface PlayerIndexItemDto {
  position: number;
  questionId: string;
  publicId?: number | null;
  status: PlayerQuestionStatus;
  isFavorite: boolean;
}

export interface PlayerQuestionOptionDto {
  key: string;
  text: string;
}

export interface PlayerQuestionMaterialDto {
  id: string;
  title: string | null;
  materialType: string;
  content: string;
}

export interface PlayerQuestionUserStateDto {
  isFavorite: boolean;
  attemptsCount: number;
  correctCount: number;
  lastAnswer: string | null;
  lastIsCorrect: boolean | null;
  personalNote: string | null;
}

export interface PlayerQuestionDto {
  position: number;
  questionId: string;
  publicId?: number | null;
  questionType: string;
  statement: string;
  options: PlayerQuestionOptionDto[];
  materials: PlayerQuestionMaterialDto[];
  board: string | null;
  institution: string | null;
  contestName: string | null;
  positionName: string | null;
  examYear: number | null;
  subjectName: string | null;
  topicPath: string | null;
  isOutdated: boolean;
  isVoid: boolean;
  difficultyLevel: string | null;
  /**
   * Preenchido apenas quando o usuario ja respondeu (attemptsCount > 0) ou a questao esta anulada.
   */
  officialAnswer: string | null;
  aiCommentary: string | null;
  aiCommentaryModel?: string | null;
  aiCommentaryGeneratedAt?: string | null;
  commentsCount?: number;
  userState: PlayerQuestionUserStateDto;
}

export interface PlayerFolderOptionDto {
  id: string;
  name: string;
}

export interface PlayerNotebookMetaDto {
  id: string;
  folderId: string;
  folderName: string;
  name: string;
  totalQuestions: number;
  currentIndex: number;
}

export interface NotebookPlayerBootstrapDto {
  notebook: PlayerNotebookMetaDto;
  items: PlayerIndexItemDto[];
  currentIndex: number;
  initialQuestion: PlayerQuestionDto | null;
  folders: PlayerFolderOptionDto[];
}

export interface SubmitAnswerResponseDto {
  questionId: string;
  position: number;
  status: PlayerQuestionStatus;
  isCorrect: boolean;
  isAnnulled: boolean;
  officialAnswer: string | null;
  selectedAnswer: string;
  userState: PlayerQuestionUserStateDto;
}

export interface AiCommentaryResponseDto {
  commentary: string;
  cached: boolean;
  modelUsed: string | null;
  generatedAt?: string | null;
}

export interface QuestionCommentClientDto {
  id: string;
  questionId: string;
  authorDisplayName: string;
  authorInitials: string;
  content: string;
  upvotesCount: number;
  downvotesCount: number;
  score: number;
  userVote: -1 | 0 | 1;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookSummarySubjectDto {
  subjectName: string;
  total: number;
  solved: number;
  correct: number;
  incorrect: number;
  accuracyPct: number | null;
}

export interface NotebookSummaryDto {
  notebookId: string;
  notebookName: string;
  totalQuestions: number;
  solvedCount: number;
  correctCount: number;
  incorrectCount: number;
  voidCount: number;
  unsolvedCount: number;
  favoritesCount: number;
  accuracyPct: number | null;
  subjects: NotebookSummarySubjectDto[];
}

export function formatAccuracyPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1).replace('.', ',')}%`;
}

export function computeAccuracyPct(correct: number, solvedValid: number): number | null {
  if (solvedValid <= 0) return null;
  return Number(((correct / solvedValid) * 100).toFixed(1));
}

export function formatOptionDisplayKey(key: string, questionType: string): string {
  const normalized = key.trim().toUpperCase();
  if (questionType === 'TRUE_FALSE') {
    if (normalized === 'C' || normalized === 'TRUE' || normalized === 'CERTO') return 'Certo';
    if (normalized === 'E' || normalized === 'FALSE' || normalized === 'ERRADO') return 'Errado';
  }
  return normalized;
}

/**
 * Formata o ID numerico global unico da questao (ex.: `#100042`), vindo de
 * `qb_questions.public_id`. Mantem fallback deterministico apenas se ausente em dados legados.
 */
export function formatUniqueQuestionCode(
  questionId: string,
  publicId?: number | null,
): string {
  if (typeof publicId === 'number' && Number.isSafeInteger(publicId) && publicId > 0) {
    return `#${publicId}`;
  }
  const cleanHex = questionId.replace(/-/g, '').slice(0, 8);
  const parsed = Number.parseInt(cleanHex, 16);
  if (!Number.isFinite(parsed)) return `#${cleanHex.toUpperCase() || '0000000'}`;
  const numeric7 = 1_000_000 + (parsed % 9_000_000);
  return `#${numeric7}`;
}
