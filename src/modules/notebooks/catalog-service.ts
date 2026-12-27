import 'server-only';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import {
  buildGlobalCacheKey,
  CACHE_TAGS,
  cachedQuery,
} from '@/lib/cache/tags';
import type { AppDatabase } from '@/server/db';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  exams,
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  subjects,
  topicNodes,
  type FilterCatalogCategory,
  type FilterCatalogItemRecord,
} from '@/server/db/schema';
import {
  loadAllFilterCatalogItems,
  seedCoreContestSubjects,
  slugifyCatalogLabel,
} from '@/server/db/seeds/filter-catalog';
import { stripAccentsLower } from './normalization';
import type { NotebookTenantContext } from './filter-engine';

export interface CatalogTreeItemDto {
  id: string;
  category: FilterCatalogCategory;
  name: string;
  slug: string;
  isFolder: boolean;
  questionCount: number;
  children: CatalogTreeItemDto[];
}

export interface OrganCatalogItemDto {
  organ: string;
  questionCount: number;
  roles: Array<{ name: string; questionCount: number }>;
}

export interface SubjectCatalogNodeDto {
  id: string;
  name: string;
  normalizedName: string;
  questionCount: number;
  children: TopicCatalogNodeDto[];
}

export interface TopicCatalogNodeDto {
  id: string;
  name: string;
  normalizedName: string;
  questionCount: number;
  children: TopicCatalogNodeDto[];
}

export interface QuestionsCatalogDto {
  subjects: SubjectCatalogNodeDto[];
  boards: CatalogTreeItemDto[];
  organs: OrganCatalogItemDto[];
  years: Array<{ year: number; questionCount: number }>;
  areas: CatalogTreeItemDto[];
  educationLevels: CatalogTreeItemDto[];
  degrees: CatalogTreeItemDto[];
  regions: CatalogTreeItemDto[];
}

interface GlobalCatalogSnapshot {
  items: Array<{
    id: string;
    category: FilterCatalogCategory;
    parentId: string | null;
    name: string;
    slug: string;
    isFolder: boolean;
    sortOrder: number;
  }>;
  canonicalSubjects: Array<{ id: string; name: string; normalizedName: string }>;
  canonicalTopics: Array<{
    id: string;
    subjectId: string;
    parentId: string | null;
    name: string;
    normalizedName: string;
  }>;
}

function buildCatalogTree(
  items: GlobalCatalogSnapshot['items'],
  category: FilterCatalogCategory,
  countBySlug: Map<string, number>,
): CatalogTreeItemDto[] {
  const filtered = items.filter((i) => i.category === category);
  const byParent = new Map<string | null, GlobalCatalogSnapshot['items']>();
  for (const item of filtered) {
    const key = item.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(item);
    byParent.set(key, list);
  }

  const buildNode = (item: GlobalCatalogSnapshot['items'][number]): CatalogTreeItemDto => {
    const childItems = (byParent.get(item.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
    const children = childItems.map(buildNode);
    const ownCount = countBySlug.get(item.slug.toLowerCase()) ?? 0;
    const childrenCount = children.reduce((acc, c) => acc + c.questionCount, 0);
    return {
      id: item.id,
      category: item.category,
      name: item.name,
      slug: item.slug,
      isFolder: item.isFolder,
      questionCount: ownCount + childrenCount,
      children,
    };
  };

  const roots = (byParent.get(null) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  return roots.map(buildNode);
}

async function loadGlobalCatalogSnapshot(db: AppDatabase): Promise<GlobalCatalogSnapshot> {
  return cachedQuery(
    async () => {
      const items: FilterCatalogItemRecord[] = await loadAllFilterCatalogItems(db);
      const existingSubjs = await db.select({ id: canonicalSubjects.id }).from(canonicalSubjects).limit(1);
      if (existingSubjs.length === 0) {
        await seedCoreContestSubjects(db);
      }
      const [cSubjs, cTopics] = await Promise.all([
        db
          .select({
            id: canonicalSubjects.id,
            name: canonicalSubjects.name,
            normalizedName: canonicalSubjects.normalizedName,
          })
          .from(canonicalSubjects)
          .orderBy(asc(canonicalSubjects.name)),
        db
          .select({
            id: canonicalTopicNodes.id,
            subjectId: canonicalTopicNodes.subjectId,
            parentId: canonicalTopicNodes.parentId,
            name: canonicalTopicNodes.name,
            normalizedName: canonicalTopicNodes.normalizedName,
          })
          .from(canonicalTopicNodes)
          .orderBy(asc(canonicalTopicNodes.name)),
      ]);

      return {
        items: items.map((i) => ({
          id: i.id,
          category: i.category as FilterCatalogCategory,
          parentId: i.parentId,
          name: i.name,
          slug: i.slug,
          isFolder: i.isFolder,
          sortOrder: i.sortOrder,
        })),
        canonicalSubjects: cSubjs,
        canonicalTopics: cTopics,
      };
    },
    buildGlobalCacheKey('filter-catalog-snapshot'),
    {
      tags: [CACHE_TAGS.filterCatalog(), CACHE_TAGS.canonicalTaxonomy()],
      revalidate: 300,
    },
  );
}

/**
 * Retorna os catalogos globais (cacheados) mesclados com orgaos/cargos/anos/bancas dinamicas
 * e contagem real de questoes disponiveis por item.
 */
export async function getQuestionsCatalog(
  db: AppDatabase,
  ctx: NotebookTenantContext,
): Promise<QuestionsCatalogDto> {
  const [
    snapshot,
    boardCounts,
    yearCounts,
    organRoleCounts,
    examMetaCounts,
    subjectCounts,
    topicCounts,
    userSubjects,
    userTopics,
  ] = await Promise.all([
    loadGlobalCatalogSnapshot(db),
    db
      .select({
        board: qbQuestions.board,
        total: sql<number>`count(*)::int`,
      })
      .from(qbQuestions)
      .where(isNotNull(qbQuestions.board))
      .groupBy(qbQuestions.board),
    db
      .select({
        year: qbQuestions.examYear,
        total: sql<number>`count(*)::int`,
      })
      .from(qbQuestions)
      .where(isNotNull(qbQuestions.examYear))
      .groupBy(qbQuestions.examYear),
    db
      .select({
        institution: qbQuestions.institution,
        contestName: qbQuestions.contestName,
        positionName: qbQuestions.positionName,
        total: sql<number>`count(*)::int`,
      })
      .from(qbQuestions)
      .groupBy(qbQuestions.institution, qbQuestions.contestName, qbQuestions.positionName),
    db
      .select({
        areaSlug: exams.areaSlug,
        educationLevel: exams.educationLevel,
        degreeSlug: exams.degreeSlug,
        sphere: exams.sphere,
        stateUf: exams.stateUf,
        total: sql<number>`count(distinct ${qbQuestionOccurrences.questionId})::int`,
      })
      .from(qbQuestionOccurrences)
      .innerJoin(exams, eq(exams.id, qbQuestionOccurrences.examId))
      .groupBy(
        exams.areaSlug,
        exams.educationLevel,
        exams.degreeSlug,
        exams.sphere,
        exams.stateUf,
      ),
    db
      .select({
        normalizedName: subjects.normalizedName,
        total: sql<number>`count(distinct ${qbQuestionOccurrences.questionId})::int`,
      })
      .from(qbQuestionOccurrences)
      .innerJoin(
        questionClassifications,
        and(
          eq(questionClassifications.examQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          eq(questionClassifications.isPrimary, true),
        ),
      )
      .innerJoin(subjects, eq(subjects.id, questionClassifications.subjectId))
      .groupBy(subjects.normalizedName),
    db
      .select({
        normalizedName: topicNodes.normalizedName,
        total: sql<number>`count(distinct ${qbQuestionOccurrences.questionId})::int`,
      })
      .from(qbQuestionOccurrences)
      .innerJoin(
        questionClassifications,
        and(
          eq(questionClassifications.examQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          eq(questionClassifications.isPrimary, true),
        ),
      )
      .innerJoin(topicNodes, eq(topicNodes.id, questionClassifications.topicNodeId))
      .groupBy(topicNodes.normalizedName),
    db
      .select({
        id: subjects.id,
        name: subjects.name,
        normalizedName: subjects.normalizedName,
      })
      .from(subjects)
      .where(eq(subjects.userId, ctx.userId)),
    db
      .select({
        id: topicNodes.id,
        subjectId: topicNodes.subjectId,
        parentId: topicNodes.parentId,
        name: topicNodes.name,
        normalizedName: topicNodes.normalizedName,
      })
      .from(topicNodes)
      .where(eq(topicNodes.userId, ctx.userId)),
  ]);

  // 1. Bancas: mescla catalogo + novas bancas dinamicas de qb_questions
  const boardCountBySlug = new Map<string, number>();
  const knownBoardSlugs = new Set(
    snapshot.items.filter((i) => i.category === 'BOARD').map((i) => i.slug.toLowerCase()),
  );
  const dynamicBoards: CatalogTreeItemDto[] = [];

  for (const row of boardCounts) {
    const label = row.board?.trim();
    if (!label) continue;
    const slug = slugifyCatalogLabel(label);
    const total = Number(row.total ?? 0);

    // Mapeia variacoes comuns para o slug canonico do catalogo
    const canonicalSlug =
      slug === 'cespe' || slug.includes('cebraspe')
        ? 'cebraspe-cespe'
        : slug.includes('cesgranrio')
          ? 'cesgranrio'
          : slug.includes('getulio-vargas') || slug === 'fgv'
            ? 'fgv'
            : slug.includes('carlos-chagas') || slug === 'fcc'
              ? 'fcc'
              : slug.includes('vunesp')
                ? 'vunesp'
                : slug;

    boardCountBySlug.set(canonicalSlug, (boardCountBySlug.get(canonicalSlug) ?? 0) + total);

    if (!knownBoardSlugs.has(canonicalSlug)) {
      knownBoardSlugs.add(canonicalSlug);
      dynamicBoards.push({
        id: `dynamic-board-${canonicalSlug}`,
        category: 'BOARD',
        name: label,
        slug: canonicalSlug,
        isFolder: false,
        questionCount: total,
        children: [],
      });
    }
  }

  const boards = [
    ...buildCatalogTree(snapshot.items, 'BOARD', boardCountBySlug),
    ...dynamicBoards.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  ];

  // 2. Areas, Escolaridade, Formacao, Regioes
  const areaCountBySlug = new Map<string, number>();
  const eduCountBySlug = new Map<string, number>();
  const degreeCountBySlug = new Map<string, number>();
  const regionCountBySlug = new Map<string, number>();

  for (const row of examMetaCounts) {
    const n = Number(row.total ?? 0);
    if (row.areaSlug) {
      const slug = slugifyCatalogLabel(row.areaSlug);
      areaCountBySlug.set(slug, (areaCountBySlug.get(slug) ?? 0) + n);
    }
    if (row.educationLevel) {
      const slug = slugifyCatalogLabel(row.educationLevel);
      eduCountBySlug.set(slug, (eduCountBySlug.get(slug) ?? 0) + n);
    }
    if (row.degreeSlug) {
      const slug = slugifyCatalogLabel(row.degreeSlug);
      degreeCountBySlug.set(slug, (degreeCountBySlug.get(slug) ?? 0) + n);
    }
    if (row.sphere) {
      const sp = row.sphere.toLowerCase();
      if (sp === 'federal') {
        regionCountBySlug.set('federal', (regionCountBySlug.get('federal') ?? 0) + n);
      } else if ((sp === 'estadual' || sp === 'municipal') && row.stateUf) {
        const key = `${sp}-${row.stateUf.trim().toLowerCase()}`;
        regionCountBySlug.set(key, (regionCountBySlug.get(key) ?? 0) + n);
      }
    }
  }

  const areas = buildCatalogTree(snapshot.items, 'AREA', areaCountBySlug);
  const educationLevels = buildCatalogTree(snapshot.items, 'EDUCATION', eduCountBySlug);
  const degrees = buildCatalogTree(snapshot.items, 'DEGREE', degreeCountBySlug);
  const regions = buildCatalogTree(snapshot.items, 'REGION', regionCountBySlug);

  // 3. Orgaos -> Cargos dinamicos
  const organMap = new Map<string, { total: number; roles: Map<string, number> }>();
  for (const row of organRoleCounts) {
    const organLabel = row.institution?.trim() || row.contestName?.trim();
    if (!organLabel) continue;
    const total = Number(row.total ?? 0);
    const entry = organMap.get(organLabel) ?? { total: 0, roles: new Map() };
    entry.total += total;
    const roleLabel = row.positionName?.trim();
    if (roleLabel) {
      entry.roles.set(roleLabel, (entry.roles.get(roleLabel) ?? 0) + total);
    }
    organMap.set(organLabel, entry);
  }

  const organs: OrganCatalogItemDto[] = Array.from(organMap.entries())
    .map(([organ, data]) => ({
      organ,
      questionCount: data.total,
      roles: Array.from(data.roles.entries())
        .map(([name, questionCount]) => ({ name, questionCount }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    }))
    .sort((a, b) => a.organ.localeCompare(b.organ, 'pt-BR'));

  // 4. Anos
  const years = yearCounts
    .filter((r): r is { year: number; total: number } => typeof r.year === 'number')
    .map((r) => ({ year: r.year, questionCount: Number(r.total ?? 0) }))
    .sort((a, b) => b.year - a.year);

  // 5. Materias e Assuntos (canonicos + extras do usuario com contagens)
  const subjectCountByNorm = new Map(subjectCounts.map((r) => [r.normalizedName, Number(r.total ?? 0)]));
  const topicCountByNorm = new Map(topicCounts.map((r) => [r.normalizedName, Number(r.total ?? 0)]));

  const mergedSubjectsByNorm = new Map<
    string,
    { id: string; name: string; normalizedName: string; topics: typeof snapshot.canonicalTopics }
  >();

  for (const cs of snapshot.canonicalSubjects) {
    mergedSubjectsByNorm.set(cs.normalizedName, {
      id: cs.id,
      name: cs.name,
      normalizedName: cs.normalizedName,
      topics: snapshot.canonicalTopics.filter((t) => t.subjectId === cs.id),
    });
  }

  const userSubjectNormById = new Map(userSubjects.map((s) => [s.id, s.normalizedName]));
  for (const us of userSubjects) {
    if (!mergedSubjectsByNorm.has(us.normalizedName)) {
      mergedSubjectsByNorm.set(us.normalizedName, {
        id: us.id,
        name: us.name,
        normalizedName: us.normalizedName,
        topics: [],
      });
    }
    const target = mergedSubjectsByNorm.get(us.normalizedName)!;
    const existingTopicNorms = new Set(target.topics.map((t) => t.normalizedName));
    for (const ut of userTopics) {
      if (userSubjectNormById.get(ut.subjectId) === us.normalizedName && !existingTopicNorms.has(ut.normalizedName)) {
        target.topics.push({
          id: ut.id,
          subjectId: target.id,
          parentId: ut.parentId,
          name: ut.name,
          normalizedName: ut.normalizedName,
        });
        existingTopicNorms.add(ut.normalizedName);
      }
    }
  }

  const subjectsTree: SubjectCatalogNodeDto[] = Array.from(mergedSubjectsByNorm.values())
    .sort((a, b) => stripAccentsLower(a.name).localeCompare(stripAccentsLower(b.name)))
    .map((subj) => {
      const topicByParent = new Map<string | null, typeof subj.topics>();
      for (const t of subj.topics) {
        const key = t.parentId ?? null;
        const list = topicByParent.get(key) ?? [];
        list.push(t);
        topicByParent.set(key, list);
      }

      const buildTopic = (t: (typeof subj.topics)[number], seen: Set<string>): TopicCatalogNodeDto => {
        seen.add(t.id);
        const kids = (topicByParent.get(t.id) ?? []).filter((c) => !seen.has(c.id));
        const children = kids.map((c) => buildTopic(c, new Set(seen)));
        return {
          id: t.id,
          name: t.name,
          normalizedName: t.normalizedName,
          questionCount: topicCountByNorm.get(t.normalizedName) ?? 0,
          children,
        };
      };

      const rootTopics = (topicByParent.get(null) ?? []).map((t) => buildTopic(t, new Set()));
      return {
        id: subj.id,
        name: subj.name,
        normalizedName: subj.normalizedName,
        questionCount: subjectCountByNorm.get(subj.normalizedName) ?? 0,
        children: rootTopics,
      };
    });

  return {
    subjects: subjectsTree,
    boards,
    organs,
    years,
    areas,
    educationLevels,
    degrees,
    regions,
  };
}
