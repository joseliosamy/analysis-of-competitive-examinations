import { describe, expect, it, vi } from 'vitest';
import {
  addStatementTerm,
  buildActiveFilterChips,
  BUILDER_CATEGORIES,
  computeSeriesPreview,
  countCategoryActiveFilters,
  countTotalActiveFilters,
  createDebouncedAbortableRunner,
  EMPTY_BUILDER_FILTERS,
  filterGenericTree,
  normalizeLoadedFilters,
  suggestNotebookName,
  toggleExcludeItem,
  toggleIncludeItem,
  type GenericTreeNode,
} from '@/components/questoes/notebooks/builder/builder-state';

describe('Fase C — Estado e lógica pura do Construtor de Cadernos', () => {
  it('mantém exatamente as 11 categorias na ordem oficial', () => {
    expect(BUILDER_CATEGORIES.map((c) => c.label)).toEqual([
      'Matéria e assunto',
      'Banca',
      'Órgão e cargo',
      'Ano',
      'Área (Carreira)',
      'Escolaridade',
      'Formação',
      'Região',
      'Favoritas',
      'Enunciados',
      'Opções',
    ]);
  });

  it('alterna inclusão e exclusão de forma mutuamente exclusiva', () => {
    let list = { include: [] as string[], exclude: [] as string[] };
    list = toggleIncludeItem(list, 'Seguridade Social');
    expect(list).toEqual({ include: ['Seguridade Social'], exclude: [] });

    // Mover para exclude remove de include automaticamente
    list = toggleExcludeItem(list, 'Seguridade Social');
    expect(list).toEqual({ include: [], exclude: ['Seguridade Social'] });

    // Clicar novamente remove de exclude
    list = toggleExcludeItem(list, 'Seguridade Social');
    expect(list).toEqual({ include: [], exclude: [] });
  });

  it('adiciona e normaliza termos em Enunciados ignorando acentos e evitando duplicatas', () => {
    let state = structuredClone(EMPTY_BUILDER_FILTERS);
    state = addStatementTerm(state, '  Doença   Grave ', 'include');
    // Duplicata sem acento nao deve entrar duas vezes
    state = addStatementTerm(state, 'doenca grave', 'include');
    expect(state.statementTerms.include).toEqual(['doenca grave']);

    // Trocar para exclude move o termo
    state = addStatementTerm(state, 'DOENÇA GRAVE', 'exclude');
    expect(state.statementTerms.include).toEqual([]);
    expect(state.statementTerms.exclude).toEqual(['doenca grave']);
  });

  it('conta filtros, gera chips ativos e aplica atalhos rápidos', () => {
    let state = structuredClone(EMPTY_BUILDER_FILTERS);
    state = {
      ...state,
      topicNodes: { include: ['Seguridade Social'], exclude: ['Aposentadoria Especial'] },
      boards: { include: ['cebraspe-cespe'], exclude: ['fgv'] },
      options: {
        ...state.options,
        removeAnnulled: true,
        removeOutdated: true,
      },
    };

    expect(countCategoryActiveFilters(state, 'subjects')).toBe(2);
    expect(countCategoryActiveFilters(state, 'boards')).toBe(2);
    expect(countCategoryActiveFilters(state, 'options')).toBe(2);
    expect(countTotalActiveFilters(state)).toBe(6);

    const lookup = new Map([
      ['cebraspe-cespe', 'CEBRASPE (CESPE)'],
      ['fgv', 'FGV'],
    ]);
    const chips = buildActiveFilterChips(state, lookup);
    expect(chips).toHaveLength(6);
    expect(chips.some((c) => c.label === 'Remover anuladas')).toBe(true);
    expect(chips.some((c) => c.label === 'Remover desatualizadas')).toBe(true);
    expect(chips.some((c) => c.prefix === 'Excluir Banca' && c.label === 'FGV')).toBe(true);

    // Remover 1 chip funciona de forma imutavel
    const annulledChip = chips.find((c) => c.id === 'opt:removeAnnulled')!;
    const afterRemove = annulledChip.remove(state);
    expect(afterRemove.options.removeAnnulled).toBe(false);
    expect(state.options.removeAnnulled).toBe(true);
  });

  it('sugere nome automático inteligente e normaliza JSON carregado', () => {
    const lookup = new Map([['cebraspe-cespe', 'CEBRASPE']]);
    const loaded = normalizeLoadedFilters({
      topicNodes: { include: ['Seguridade Social'] },
      boards: { include: ['cebraspe-cespe'] },
      years: { include: [2024] },
      options: { removeAnnulled: true },
    });

    expect(suggestNotebookName(loaded, lookup)).toBe('Seguridade Social — CEBRASPE (2024)');
    expect(suggestNotebookName(EMPTY_BUILDER_FILTERS, lookup)).toBe('Caderno de Estudo');
  });

  it('calcula prévia correta para geração de cadernos em série', () => {
    const preview = computeSeriesPreview('INSS Revisão', 120, undefined, 50);
    expect(preview).toEqual([
      { part: 1, totalParts: 3, name: 'INSS Revisão (1/3)', count: 50 },
      { part: 2, totalParts: 3, name: 'INSS Revisão (2/3)', count: 50 },
      { part: 3, totalParts: 3, name: 'INSS Revisão (3/3)', count: 20 },
    ]);

    const limited = computeSeriesPreview('INSS Revisão', 120, 75, 50);
    expect(limited).toEqual([
      { part: 1, totalParts: 2, name: 'INSS Revisão (1/2)', count: 50 },
      { part: 2, totalParts: 2, name: 'INSS Revisão (2/2)', count: 25 },
    ]);
  });

  it('filtra árvore ignorando acentos e auto-expande pais dos resultados', () => {
    const tree: GenericTreeNode[] = [
      {
        id: 'reg-est',
        value: 'estadual',
        label: 'Estadual',
        isFolder: true,
        questionCount: 2,
        children: [
          {
            id: 'reg-pb',
            value: 'estadual-pb',
            label: 'Paraíba (PB)',
            isFolder: false,
            questionCount: 2,
            children: [],
          },
          {
            id: 'reg-sp',
            value: 'estadual-sp',
            label: 'São Paulo (SP)',
            isFolder: false,
            questionCount: 0,
            children: [],
          },
        ],
      },
    ];

    const searched = filterGenericTree(tree, 'paraiba', false);
    expect(searched.nodes).toHaveLength(1);
    expect(searched.nodes[0]!.children.map((c) => c.value)).toEqual(['estadual-pb']);
    expect(searched.autoExpandedIds).toEqual(['reg-est']);

    const onlyWithQ = filterGenericTree(tree, '', true);
    expect(onlyWithQ.nodes[0]!.children.map((c) => c.value)).toEqual(['estadual-pb']);
  });

  it('aplica debounce de 250ms e cancela requisições obsoletas via AbortController', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const receivedValues: string[] = [];

    const fn = vi.fn(async (val: string, signal: AbortSignal) => {
      signals.push(signal);
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => resolve(), 100);
        signal.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new Error('aborted'));
        });
      });
      return val;
    });

    const runner = createDebouncedAbortableRunner(fn, 250);
    runner.schedule('first', { onSuccess: (r) => receivedValues.push(r) });
    vi.advanceTimersByTime(150);
    runner.schedule('second', { onSuccess: (r) => receivedValues.push(r) });
    vi.advanceTimersByTime(250);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith('second', expect.any(AbortSignal));

    // Agenda terceira antes da segunda resolver -> aborta a segunda
    vi.advanceTimersByTime(50);
    runner.schedule('third', { onSuccess: (r) => receivedValues.push(r) });
    vi.advanceTimersByTime(250);
    expect(signals[0]?.aborted).toBe(true);

    vi.advanceTimersByTime(120);
    await Promise.resolve();
    await Promise.resolve();
    expect(receivedValues).toEqual(['third']);

    runner.cancel();
    vi.useRealTimers();
  });
});
