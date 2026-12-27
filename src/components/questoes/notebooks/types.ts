export interface FolderItemClientDto {
  id: string;
  name: string;
  icon: string | null;
  deletedAt: string | null;
  notebooksCount: number;
  totalQuestions: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookItemClientDto {
  id: string;
  folderId: string;
  name: string;
  filtersJson: Record<string, unknown>;
  totalQuestions: number;
  solvedCount: number;
  currentIndex: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrashNotebookClientDto {
  id: string;
  folderId: string;
  folderName: string;
  name: string;
  filtersJson: Record<string, unknown>;
  totalQuestions: number;
  currentIndex: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FolderPerformanceClientDto {
  folderId: string;
  notebooksCount: number;
  totalQuestions: number;
  solvedCount: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPct: number | null;
}

export type ViewMode = 'grid' | 'list';

export const FOLDER_COLOR_PRESETS = [
  { key: 'blue', label: 'Azul', className: 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300' },
  { key: 'emerald', label: 'Verde', className: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300' },
  { key: 'amber', label: 'Âmbar', className: 'bg-amber-500/12 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300' },
  { key: 'violet', label: 'Violeta', className: 'bg-violet-500/12 text-violet-600 dark:bg-violet-400/15 dark:text-violet-300' },
  { key: 'rose', label: 'Rosa', className: 'bg-rose-500/12 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300' },
  { key: 'slate', label: 'Neutro', className: 'bg-slate-500/12 text-slate-600 dark:bg-slate-400/15 dark:text-slate-300' },
] as const;

export function getFolderColorClass(icon: string | null): string {
  const found = FOLDER_COLOR_PRESETS.find((p) => p.key === icon);
  return found?.className ?? FOLDER_COLOR_PRESETS[0].className;
}

export function formatShortDatePtBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function extractFilterChips(
  filtersJson: Record<string, unknown> | null | undefined,
): { chips: string[]; extraCount: number } {
  if (!filtersJson || typeof filtersJson !== 'object') {
    return { chips: [], extraCount: 0 };
  }

  const all: string[] = [];
  const pushInclude = (key: string) => {
    const group = filtersJson[key];
    if (!group || typeof group !== 'object') return;
    const include = (group as { include?: unknown }).include;
    if (!Array.isArray(include)) return;
    for (const item of include) {
      if (typeof item === 'string' && item.trim()) {
        all.push(item.trim());
      } else if (typeof item === 'number') {
        all.push(String(item));
      }
    }
  };

  pushInclude('subjects');
  pushInclude('boards');
  pushInclude('years');
  pushInclude('organs');
  pushInclude('areas');
  pushInclude('educationLevels');

  const maxVisible = 3;
  return {
    chips: all.slice(0, maxVisible),
    extraCount: Math.max(0, all.length - maxVisible),
  };
}
