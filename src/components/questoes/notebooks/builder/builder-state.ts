export type BuilderCategoryKey =
  | 'subjects'
  | 'boards'
  | 'organs'
  | 'years'
  | 'areas'
  | 'educationLevels'
  | 'degrees'
  | 'regions'
  | 'favorites'
  | 'statementTerms'
  | 'options';

export interface BuilderCategoryDef {
  key: BuilderCategoryKey;
  label: string;
  shortLabel: string;
}

/**
 * Ordem exata das 11 categorias do Construtor de Cadernos ("Filtrar Questoes").
 */
export const BUILDER_CATEGORIES: readonly BuilderCategoryDef[] = [
  { key: 'subjects', label: 'Matéria e assunto', shortLabel: 'Matéria' },
  { key: 'boards', label: 'Banca', shortLabel: 'Banca' },
  { key: 'organs', label: 'Órgão e cargo', shortLabel: 'Órgão' },
  { key: 'years', label: 'Ano', shortLabel: 'Ano' },
  { key: 'areas', label: 'Área (Carreira)', shortLabel: 'Área' },
  { key: 'educationLevels', label: 'Escolaridade', shortLabel: 'Escolaridade' },
  { key: 'degrees', label: 'Formação', shortLabel: 'Formação' },
  { key: 'regions', label: 'Região', shortLabel: 'Região' },
  { key: 'favorites', label: 'Favoritas', shortLabel: 'Favoritas' },
  { key: 'statementTerms', label: 'Enunciados', shortLabel: 'Enunciados' },
  { key: 'options', label: 'Opções', shortLabel: 'Opções' },
] as const;

export type DifficultyLevel = 'VERY_EASY' | 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD';
export type FavoritesFilterValue = 'ALL' | 'ONLY_FAVORITES' | 'EXCLUDE_FAVORITES';
export type CommentaryFilterValue =
  | 'ANY'
  | 'HAS_COMMENTARY'
  | 'HAS_AI_COMMENTARY'
  | 'HAS_PERSONAL_NOTE';
export type QuestionTypeFilterValue = 'SINGLE_CHOICE' | 'TRUE_FALSE';
export type ExpectedAnswerFilterValue = 'ANY' | 'C' | 'E';
export type ResolutionStatusFilterValue =
  | 'EXCLUDE_CORRECT'
  | 'EXCLUDE_WRONG'
  | 'EXCLUDE_SOLVED'
  | 'ONLY_UNSOLVED'
  | 'ONLY_WRONG'
  | 'ONLY_CORRECT'
  | 'ONLY_SOLVED';

export type NotebookOrderBy = 'RECENT' | 'OLDEST' | 'RANDOM' | 'SUBJECT';

export interface IncludeExcludeList<T extends string | number> {
  include: T[];
  exclude: T[];
}

export interface BuilderFiltersState {
  subjects: IncludeExcludeList<string>;
  topicNodes: IncludeExcludeList<string>;
  boards: IncludeExcludeList<string>;
  organs: IncludeExcludeList<string>;
  roles: IncludeExcludeList<string>;
  years: IncludeExcludeList<number>;
  areas: IncludeExcludeList<string>;
  educationLevels: IncludeExcludeList<string>;
  degrees: IncludeExcludeList<string>;
  regions: IncludeExcludeList<string>;
  favorites: FavoritesFilterValue;
  statementTerms: IncludeExcludeList<string>;
  options: {
    removeAnnulled: boolean;
    removeOutdated: boolean;
    commentary: CommentaryFilterValue;
    difficulties: DifficultyLevel[];
    questionTypes: QuestionTypeFilterValue[];
    expectedAnswer: ExpectedAnswerFilterValue;
    resolutionStatus: ResolutionStatusFilterValue[];
  };
}

export const EMPTY_BUILDER_FILTERS: BuilderFiltersState = {
  subjects: { include: [], exclude: [] },
  topicNodes: { include: [], exclude: [] },
  boards: { include: [], exclude: [] },
  organs: { include: [], exclude: [] },
  roles: { include: [], exclude: [] },
  years: { include: [], exclude: [] },
  areas: { include: [], exclude: [] },
  educationLevels: { include: [], exclude: [] },
  degrees: { include: [], exclude: [] },
  regions: { include: [], exclude: [] },
  favorites: 'ALL',
  statementTerms: { include: [], exclude: [] },
  options: {
    removeAnnulled: false,
    removeOutdated: false,
    commentary: 'ANY',
    difficulties: [],
    questionTypes: [],
    expectedAnswer: 'ANY',
    resolutionStatus: [],
  },
};

export interface DifficultyBreakdownClientDto {
  VERY_EASY: number;
  EASY: number;
  MEDIUM: number;
  HARD: number;
  VERY_HARD: number;
  UNCLASSIFIED: number;
}

export interface SubjectBreakdownClientItem {
  subjectName: string;
  count: number;
}

export interface FilterPreviewClientDto {
  totalFound: number;
  difficultyBreakdown: DifficultyBreakdownClientDto;
  subjectBreakdown: SubjectBreakdownClientItem[];
}

export interface GenericTreeNode {
  id: string;
  value: string;
  label: string;
  isFolder: boolean;
  questionCount: number;
  filterKind?: 'subject' | 'topic' | 'organ' | 'role' | 'default';
  children: GenericTreeNode[];
}

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  VERY_EASY: 'Muito fácil',
  EASY: 'Fácil',
  MEDIUM: 'Média',
  HARD: 'Difícil',
  VERY_HARD: 'Muito difícil',
};

export const COMMENTARY_LABELS: Record<Exclude<CommentaryFilterValue, 'ANY'>, string> = {
  HAS_COMMENTARY: 'Comentadas (IA ou nota)',
  HAS_AI_COMMENTARY: 'Com comentário IA',
  HAS_PERSONAL_NOTE: 'Com anotação pessoal',
};

export const QUESTION_TYPE_LABELS: Record<QuestionTypeFilterValue, string> = {
  SINGLE_CHOICE: 'Múltipla escolha',
  TRUE_FALSE: 'Certo ou Errado',
};

export const RESOLUTION_STATUS_LABELS: Record<ResolutionStatusFilterValue, string> = {
  EXCLUDE_CORRECT: 'Remover as que acertei',
  EXCLUDE_WRONG: 'Remover as que errei',
  EXCLUDE_SOLVED: 'Remover resolvidas',
  ONLY_UNSOLVED: 'Somente nunca resolvidas',
  ONLY_WRONG: 'Somente as que errei',
  ONLY_CORRECT: 'Somente as que acertei',
  ONLY_SOLVED: 'Somente resolvidas',
};

export function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function asNumberArray(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

function normalizeIncExcStrings(raw: unknown): IncludeExcludeList<string> {
  if (!raw || typeof raw !== 'object') return { include: [], exclude: [] };
  const obj = raw as { include?: unknown; exclude?: unknown };
  return {
    include: asStringArray(obj.include),
    exclude: asStringArray(obj.exclude),
  };
}

function normalizeIncExcNumbers(raw: unknown): IncludeExcludeList<number> {
  if (!raw || typeof raw !== 'object') return { include: [], exclude: [] };
  const obj = raw as { include?: unknown; exclude?: unknown };
  return {
    include: asNumberArray(obj.include),
    exclude: asNumberArray(obj.exclude),
  };
}

function normalizeRegionArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else if (item && typeof item === 'object') {
      const obj = item as { sphere?: string; stateUf?: string; municipality?: string };
      if (obj.sphere && obj.stateUf) {
        out.push(`${obj.sphere.toLowerCase()}-${obj.stateUf.toLowerCase()}`);
      } else if (obj.sphere) {
        out.push(obj.sphere.toLowerCase());
      } else if (obj.stateUf) {
        out.push(obj.stateUf.toLowerCase());
      } else if (obj.municipality) {
        out.push(obj.municipality);
      }
    }
  }
  return out;
}

/**
 * Converte JSON salvo em `saved_filter_presets` ou `study_notebooks.filters_json`
 * para o estado tipado do construtor sem riscos de campo ausente.
 */
export function normalizeLoadedFilters(raw: unknown): BuilderFiltersState {
  if (!raw || typeof raw !== 'object') return structuredClone(EMPTY_BUILDER_FILTERS);
  const obj = raw as Record<string, unknown>;
  const regionsRaw = (obj.regions ?? {}) as { include?: unknown; exclude?: unknown };
  const optRaw = (obj.options ?? {}) as Record<string, unknown>;

  const fav =
    obj.favorites === 'ONLY_FAVORITES' || obj.favorites === 'EXCLUDE_FAVORITES'
      ? obj.favorites
      : 'ALL';

  const commentary: CommentaryFilterValue =
    optRaw.commentary === 'HAS_COMMENTARY' ||
    optRaw.commentary === 'HAS_AI_COMMENTARY' ||
    optRaw.commentary === 'HAS_PERSONAL_NOTE'
      ? optRaw.commentary
      : 'ANY';

  const expectedAnswer: ExpectedAnswerFilterValue =
    optRaw.expectedAnswer === 'C' || optRaw.expectedAnswer === 'E'
      ? optRaw.expectedAnswer
      : 'ANY';

  return {
    subjects: normalizeIncExcStrings(obj.subjects),
    topicNodes: normalizeIncExcStrings(obj.topicNodes),
    boards: normalizeIncExcStrings(obj.boards),
    organs: normalizeIncExcStrings(obj.organs),
    roles: normalizeIncExcStrings(obj.roles),
    years: normalizeIncExcNumbers(obj.years),
    areas: normalizeIncExcStrings(obj.areas),
    educationLevels: normalizeIncExcStrings(obj.educationLevels),
    degrees: normalizeIncExcStrings(obj.degrees),
    regions: {
      include: normalizeRegionArray(regionsRaw.include),
      exclude: normalizeRegionArray(regionsRaw.exclude),
    },
    favorites: fav,
    statementTerms: normalizeIncExcStrings(obj.statementTerms),
    options: {
      removeAnnulled: Boolean(optRaw.removeAnnulled),
      removeOutdated: Boolean(optRaw.removeOutdated),
      commentary,
      difficulties: asStringArray(optRaw.difficulties) as DifficultyLevel[],
      questionTypes: asStringArray(optRaw.questionTypes) as QuestionTypeFilterValue[],
      expectedAnswer,
      resolutionStatus: asStringArray(optRaw.resolutionStatus) as ResolutionStatusFilterValue[],
    },
  };
}

/**
 * Alterna um valor em `include`, removendo de `exclude` automaticamente (mutuamente exclusivo).
 */
export function toggleIncludeItem<T extends string | number>(
  list: IncludeExcludeList<T>,
  value: T,
): IncludeExcludeList<T> {
  const exists = list.include.includes(value);
  return {
    include: exists ? list.include.filter((item) => item !== value) : [...list.include, value],
    exclude: list.exclude.filter((item) => item !== value),
  };
}

/**
 * Alterna um valor em `exclude`, removendo de `include` automaticamente (mutuamente exclusivo).
 */
export function toggleExcludeItem<T extends string | number>(
  list: IncludeExcludeList<T>,
  value: T,
): IncludeExcludeList<T> {
  const exists = list.exclude.includes(value);
  return {
    include: list.include.filter((item) => item !== value),
    exclude: exists ? list.exclude.filter((item) => item !== value) : [...list.exclude, value],
  };
}

/**
 * Adiciona termo normalizado (sem acentos, minusculo) em `statementTerms` evitando duplicatas.
 */
export function addStatementTerm(
  filters: BuilderFiltersState,
  rawTerm: string,
  mode: 'include' | 'exclude',
): BuilderFiltersState {
  const normalized = normalizeSearchText(rawTerm);
  if (!normalized) return filters;

  const target = filters.statementTerms;
  if (mode === 'include') {
    if (target.include.includes(normalized)) return filters;
    return {
      ...filters,
      statementTerms: {
        include: [...target.include, normalized],
        exclude: target.exclude.filter((t) => t !== normalized),
      },
    };
  }

  if (target.exclude.includes(normalized)) return filters;
  return {
    ...filters,
    statementTerms: {
      include: target.include.filter((t) => t !== normalized),
      exclude: [...target.exclude, normalized],
    },
  };
}

export function toggleOptionArrayValue<T extends string>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
}

export function countCategoryActiveFilters(
  filters: BuilderFiltersState,
  category: BuilderCategoryKey,
): number {
  switch (category) {
    case 'subjects':
      return (
        filters.subjects.include.length +
        filters.subjects.exclude.length +
        filters.topicNodes.include.length +
        filters.topicNodes.exclude.length
      );
    case 'boards':
      return filters.boards.include.length + filters.boards.exclude.length;
    case 'organs':
      return (
        filters.organs.include.length +
        filters.organs.exclude.length +
        filters.roles.include.length +
        filters.roles.exclude.length
      );
    case 'years':
      return filters.years.include.length + filters.years.exclude.length;
    case 'areas':
      return filters.areas.include.length + filters.areas.exclude.length;
    case 'educationLevels':
      return filters.educationLevels.include.length + filters.educationLevels.exclude.length;
    case 'degrees':
      return filters.degrees.include.length + filters.degrees.exclude.length;
    case 'regions':
      return filters.regions.include.length + filters.regions.exclude.length;
    case 'favorites':
      return filters.favorites === 'ALL' ? 0 : 1;
    case 'statementTerms':
      return filters.statementTerms.include.length + filters.statementTerms.exclude.length;
    case 'options': {
      let n = 0;
      if (filters.options.removeAnnulled) n += 1;
      if (filters.options.removeOutdated) n += 1;
      if (filters.options.commentary !== 'ANY') n += 1;
      n += filters.options.difficulties.length;
      n += filters.options.questionTypes.length;
      if (filters.options.expectedAnswer !== 'ANY') n += 1;
      n += filters.options.resolutionStatus.length;
      return n;
    }
  }
}

export function countTotalActiveFilters(filters: BuilderFiltersState): number {
  return BUILDER_CATEGORIES.reduce(
    (sum, cat) => sum + countCategoryActiveFilters(filters, cat.key),
    0,
  );
}

export interface ActiveFilterChip {
  id: string;
  mode: 'include' | 'exclude' | 'option';
  prefix: string;
  label: string;
  remove: (prev: BuilderFiltersState) => BuilderFiltersState;
}

export function buildActiveFilterChips(
  filters: BuilderFiltersState,
  labelLookup: Map<string, string>,
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  const resolveLabel = (val: string) => {
    const looked = labelLookup.get(val);
    if (looked) return looked;
    if (val.includes('::')) {
      const [org, role] = val.split('::');
      return `${org} → ${role}`;
    }
    return val;
  };

  const pushStringGroup = (
    key:
      | 'subjects'
      | 'topicNodes'
      | 'boards'
      | 'organs'
      | 'roles'
      | 'areas'
      | 'educationLevels'
      | 'degrees'
      | 'regions'
      | 'statementTerms',
    prefix: string,
  ) => {
    const group = filters[key];
    for (const val of group.include) {
      chips.push({
        id: `${key}:inc:${val}`,
        mode: 'include',
        prefix,
        label: resolveLabel(val),
        remove: (prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            include: prev[key].include.filter((item) => item !== val),
          },
        }),
      });
    }
    for (const val of group.exclude) {
      chips.push({
        id: `${key}:exc:${val}`,
        mode: 'exclude',
        prefix: `Excluir ${prefix}`,
        label: resolveLabel(val),
        remove: (prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            exclude: prev[key].exclude.filter((item) => item !== val),
          },
        }),
      });
    }
  };

  pushStringGroup('subjects', 'Matéria');
  pushStringGroup('topicNodes', 'Assunto');
  pushStringGroup('boards', 'Banca');
  pushStringGroup('organs', 'Órgão');
  pushStringGroup('roles', 'Cargo');

  for (const year of filters.years.include) {
    chips.push({
      id: `years:inc:${year}`,
      mode: 'include',
      prefix: 'Ano',
      label: String(year),
      remove: (prev) => ({
        ...prev,
        years: { ...prev.years, include: prev.years.include.filter((y) => y !== year) },
      }),
    });
  }
  for (const year of filters.years.exclude) {
    chips.push({
      id: `years:exc:${year}`,
      mode: 'exclude',
      prefix: 'Excluir Ano',
      label: String(year),
      remove: (prev) => ({
        ...prev,
        years: { ...prev.years, exclude: prev.years.exclude.filter((y) => y !== year) },
      }),
    });
  }

  pushStringGroup('areas', 'Área');
  pushStringGroup('educationLevels', 'Escolaridade');
  pushStringGroup('degrees', 'Formação');
  pushStringGroup('regions', 'Região');

  if (filters.favorites === 'ONLY_FAVORITES') {
    chips.push({
      id: 'favorites:only',
      mode: 'option',
      prefix: 'Favoritas',
      label: 'Somente favoritas',
      remove: (prev) => ({ ...prev, favorites: 'ALL' }),
    });
  } else if (filters.favorites === 'EXCLUDE_FAVORITES') {
    chips.push({
      id: 'favorites:exclude',
      mode: 'exclude',
      prefix: 'Favoritas',
      label: 'Excluir favoritas',
      remove: (prev) => ({ ...prev, favorites: 'ALL' }),
    });
  }

  pushStringGroup('statementTerms', 'Enunciado');

  if (filters.options.removeAnnulled) {
    chips.push({
      id: 'opt:removeAnnulled',
      mode: 'option',
      prefix: 'Opção',
      label: 'Remover anuladas',
      remove: (prev) => ({ ...prev, options: { ...prev.options, removeAnnulled: false } }),
    });
  }
  if (filters.options.removeOutdated) {
    chips.push({
      id: 'opt:removeOutdated',
      mode: 'option',
      prefix: 'Opção',
      label: 'Remover desatualizadas',
      remove: (prev) => ({ ...prev, options: { ...prev.options, removeOutdated: false } }),
    });
  }
  if (filters.options.commentary !== 'ANY') {
    chips.push({
      id: `opt:commentary:${filters.options.commentary}`,
      mode: 'option',
      prefix: 'Solução',
      label: COMMENTARY_LABELS[filters.options.commentary],
      remove: (prev) => ({ ...prev, options: { ...prev.options, commentary: 'ANY' } }),
    });
  }
  for (const d of filters.options.difficulties) {
    chips.push({
      id: `opt:diff:${d}`,
      mode: 'option',
      prefix: 'Dificuldade',
      label: DIFFICULTY_LABELS[d],
      remove: (prev) => ({
        ...prev,
        options: {
          ...prev.options,
          difficulties: prev.options.difficulties.filter((item) => item !== d),
        },
      }),
    });
  }
  for (const t of filters.options.questionTypes) {
    chips.push({
      id: `opt:type:${t}`,
      mode: 'option',
      prefix: 'Tipo',
      label: QUESTION_TYPE_LABELS[t],
      remove: (prev) => ({
        ...prev,
        options: {
          ...prev.options,
          questionTypes: prev.options.questionTypes.filter((item) => item !== t),
        },
      }),
    });
  }
  if (filters.options.expectedAnswer !== 'ANY') {
    chips.push({
      id: `opt:ans:${filters.options.expectedAnswer}`,
      mode: 'option',
      prefix: 'Gabarito',
      label: filters.options.expectedAnswer === 'C' ? 'CERTO' : 'ERRADO',
      remove: (prev) => ({ ...prev, options: { ...prev.options, expectedAnswer: 'ANY' } }),
    });
  }
  for (const rs of filters.options.resolutionStatus) {
    chips.push({
      id: `opt:res:${rs}`,
      mode: 'option',
      prefix: 'Histórico',
      label: RESOLUTION_STATUS_LABELS[rs],
      remove: (prev) => ({
        ...prev,
        options: {
          ...prev.options,
          resolutionStatus: prev.options.resolutionStatus.filter((item) => item !== rs),
        },
      }),
    });
  }

  return chips;
}

/**
 * Gera sugestao automatica inteligente para o nome do caderno com base nos filtros ativos.
 */
export function suggestNotebookName(
  filters: BuilderFiltersState,
  labelLookup: Map<string, string>,
): string {
  const resolve = (val: string) => labelLookup.get(val) ?? val;
  const parts: string[] = [];

  if (filters.topicNodes.include.length > 0) {
    parts.push(resolve(filters.topicNodes.include[0]!));
  } else if (filters.subjects.include.length > 0) {
    parts.push(resolve(filters.subjects.include[0]!));
  } else if (filters.areas.include.length > 0) {
    parts.push(resolve(filters.areas.include[0]!));
  } else if (filters.organs.include.length > 0) {
    parts.push(resolve(filters.organs.include[0]!));
  }

  if (filters.boards.include.length > 0) {
    parts.push(resolve(filters.boards.include[0]!));
  }

  if (filters.years.include.length === 1) {
    const yearStr = String(filters.years.include[0]!);
    if (parts.length > 0) {
      return `${parts.slice(0, 2).join(' — ')} (${yearStr})`;
    }
    return `Questões ${yearStr}`;
  }

  if (parts.length > 0) {
    return parts.slice(0, 2).join(' — ');
  }

  if (filters.statementTerms.include.length > 0) {
    return `Busca: ${filters.statementTerms.include[0]}`;
  }

  return 'Caderno de Estudo';
}

export interface SeriesPreviewItem {
  part: number;
  totalParts: number;
  name: string;
  count: number;
}

/**
 * Calcula previa de geracao em serie (sem repetir questoes).
 */
export function computeSeriesPreview(
  baseName: string,
  totalAvailable: number,
  limit: number | undefined,
  chunkSize: number,
): SeriesPreviewItem[] {
  const cleanName = baseName.trim() || 'Caderno de Estudo';
  const safeChunk = Math.max(1, Math.floor(chunkSize));
  const effectiveTotal =
    typeof limit === 'number' && limit > 0
      ? Math.min(totalAvailable, Math.floor(limit))
      : Math.max(0, Math.floor(totalAvailable));

  if (effectiveTotal <= 0) return [];
  const totalParts = Math.ceil(effectiveTotal / safeChunk);
  const items: SeriesPreviewItem[] = [];
  let remaining = effectiveTotal;
  for (let part = 1; part <= totalParts; part += 1) {
    const count = Math.min(safeChunk, remaining);
    remaining -= count;
    items.push({
      part,
      totalParts,
      name: `${cleanName} (${part}/${totalParts})`,
      count,
    });
  }
  return items;
}

/**
 * Filtra arvore recursivamente (accent-insensitive) e coleta IDs de pais para auto-expansao.
 */
export function filterGenericTree(
  nodes: GenericTreeNode[],
  rawQuery: string,
  onlyWithQuestions: boolean,
): { nodes: GenericTreeNode[]; autoExpandedIds: string[] } {
  const query = normalizeSearchText(rawQuery);
  const expanded = new Set<string>();

  const walk = (list: GenericTreeNode[]): GenericTreeNode[] => {
    const out: GenericTreeNode[] = [];
    for (const node of list) {
      const filteredChildren = walk(node.children);
      const matchesQuery = !query || normalizeSearchText(node.label).includes(query);
      const hasVisibleChildren = filteredChildren.length > 0;
      const passesCount = !onlyWithQuestions || node.questionCount > 0 || hasVisibleChildren;

      if ((matchesQuery || hasVisibleChildren) && passesCount) {
        if (query && hasVisibleChildren) {
          expanded.add(node.id);
        }
        out.push({
          ...node,
          children: filteredChildren,
        });
      }
    }
    return out;
  };

  return {
    nodes: walk(nodes),
    autoExpandedIds: Array.from(expanded),
  };
}

/**
 * Runner puro com debounce + AbortController (cancela chamadas antigas em voo).
 */
export function createDebouncedAbortableRunner<TArgs, TResult>(
  fn: (args: TArgs, signal: AbortSignal) => Promise<TResult>,
  delayMs = 250,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeController: AbortController | null = null;

  return {
    schedule(
      args: TArgs,
      callbacks: {
        onStart?: () => void;
        onSuccess?: (result: TResult) => void;
        onError?: (err: unknown) => void;
      },
    ) {
      if (timer !== null) {
        clearTimeout(timer);
      }
      if (activeController) {
        activeController.abort();
        activeController = null;
      }

      timer = setTimeout(() => {
        timer = null;
        const controller = new AbortController();
        activeController = controller;
        callbacks.onStart?.();
        fn(args, controller.signal)
          .then((result) => {
            if (!controller.signal.aborted) {
              callbacks.onSuccess?.(result);
            }
          })
          .catch((err) => {
            if (controller.signal.aborted) return;
            callbacks.onError?.(err);
          })
          .finally(() => {
            if (activeController === controller) {
              activeController = null;
            }
          });
      }, delayMs);
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    },
  };
}
