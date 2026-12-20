/**
 * Teto operacional anti-abuso para profundidade de caminhos na taxonomia (NFR-007).
 * Nao limita a estrutura a 3 niveis: permite arvores profundas e assimetricas (ate 20 niveis abaixo da materia).
 */
export const MAX_TAXONOMY_DEPTH = 20;

export function normalizeTaxonomyLabel(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function cleanTaxonomyLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export interface TaxonomyBreadcrumbItem {
  kind: 'SUBJECT' | 'TOPIC';
  id: string;
  name: string;
}

export interface TopicNodeTreeDto {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  depth: number;
  directQuestionCount: number;
  subtreeQuestionCount: number;
  childrenCount: number;
  descendantCount: number;
  breadcrumb: TaxonomyBreadcrumbItem[];
  children: TopicNodeTreeDto[];
}

export interface SubjectTreeDto {
  id: string;
  name: string;
  description: string | null;
  colorToken: string | null;
  sortOrder: number;
  isActive: boolean;
  directQuestionCount: number;
  totalQuestionCount: number;
  topicCount: number;
  children: TopicNodeTreeDto[];
}

export interface TaxonomySearchResultItem {
  kind: 'SUBJECT' | 'TOPIC';
  id: string;
  subjectId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  depth: number;
  fullPath: string;
  breadcrumb: TaxonomyBreadcrumbItem[];
  questionCount: number;
}

export interface FlatSubjectRow {
  id: string;
  name: string;
  description: string | null;
  colorToken: string | null;
  sortOrder: number;
  archivedAt: Date | null;
}

export interface FlatTopicRow {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  archivedAt: Date | null;
}

function compareByOrderThenName<T extends { sortOrder: number; name: string }>(a: T, b: T): number {
  if (a.sortOrder !== b.sortOrder) {
    return a.sortOrder - b.sortOrder;
  }
  return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
}

export function buildTaxonomyTreeFromFlat(params: {
  subjects: FlatSubjectRow[];
  topics: FlatTopicRow[];
  directSubjectQuestionCounts: Map<string, number>;
  directTopicQuestionCounts: Map<string, number>;
}): SubjectTreeDto[] {
  const sortedSubjects = [...params.subjects].sort(compareByOrderThenName);
  const topicsByParent = new Map<string, FlatTopicRow[]>();

  for (const topic of params.topics) {
    const key = topic.parentId ? `topic:${topic.parentId}` : `subject:${topic.subjectId}`;
    const list = topicsByParent.get(key) ?? [];
    list.push(topic);
    topicsByParent.set(key, list);
  }

  for (const list of topicsByParent.values()) {
    list.sort(compareByOrderThenName);
  }

  function buildTopicBranch(
    row: FlatTopicRow,
    depth: number,
    parentBreadcrumb: TaxonomyBreadcrumbItem[],
  ): TopicNodeTreeDto {
    const breadcrumb: TaxonomyBreadcrumbItem[] = [
      ...parentBreadcrumb,
      { kind: 'TOPIC', id: row.id, name: row.name },
    ];
    const childRows = topicsByParent.get(`topic:${row.id}`) ?? [];
    const children = childRows.map((child) => buildTopicBranch(child, depth + 1, breadcrumb));

    const directQuestionCount = params.directTopicQuestionCounts.get(row.id) ?? 0;
    const subtreeQuestionCount =
      directQuestionCount + children.reduce((sum, item) => sum + item.subtreeQuestionCount, 0);
    const descendantCount =
      children.length + children.reduce((sum, item) => sum + item.descendantCount, 0);

    return {
      id: row.id,
      subjectId: row.subjectId,
      parentId: row.parentId,
      name: row.name,
      description: row.description,
      sortOrder: row.sortOrder,
      isActive: row.archivedAt === null,
      depth,
      directQuestionCount,
      subtreeQuestionCount,
      childrenCount: children.length,
      descendantCount,
      breadcrumb,
      children,
    };
  }

  return sortedSubjects.map((subject) => {
    const rootBreadcrumb: TaxonomyBreadcrumbItem[] = [
      { kind: 'SUBJECT', id: subject.id, name: subject.name },
    ];
    const rootTopics = topicsByParent.get(`subject:${subject.id}`) ?? [];
    const children = rootTopics.map((row) => buildTopicBranch(row, 1, rootBreadcrumb));

    const directQuestionCount = params.directSubjectQuestionCounts.get(subject.id) ?? 0;
    const totalQuestionCount =
      directQuestionCount + children.reduce((sum, item) => sum + item.subtreeQuestionCount, 0);
    const topicCount =
      children.length + children.reduce((sum, item) => sum + item.descendantCount, 0);

    return {
      id: subject.id,
      name: subject.name,
      description: subject.description,
      colorToken: subject.colorToken,
      sortOrder: subject.sortOrder,
      isActive: subject.archivedAt === null,
      directQuestionCount,
      totalQuestionCount,
      topicCount,
      children,
    };
  });
}
