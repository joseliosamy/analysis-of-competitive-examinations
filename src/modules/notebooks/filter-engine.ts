import 'server-only';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  examQuestions,
  exams,
  filterCatalogItems,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  subjects,
  topicNodeClosure,
  topicNodes,
  userQuestionResponses,
  userQuestionStates,
} from '@/server/db/schema';
import { ensureFilterCatalogSeeded } from '@/server/db/seeds/filter-catalog';
import {
  escapeLikePattern,
  expandBoardAliases,
  isUuid,
  parseRegionFilterItem,
  sqlAccentFold,
  stripAccentsLower,
} from './normalization';
import {
  NotebookFiltersSchema,
  type NotebookFilters,
  type NotebookFiltersInput,
  type NotebookGenerationOptionsInput,
} from './schemas';

export interface NotebookTenantContext {
  tenantId: string;
  userId: string;
}

export interface DifficultyBreakdown {
  VERY_EASY: number;
  EASY: number;
  MEDIUM: number;
  HARD: number;
  VERY_HARD: number;
  UNCLASSIFIED: number;
}

export interface SubjectBreakdownItem {
  subjectName: string;
  count: number;
}

export interface FilterPreviewResult {
  totalFound: number;
  difficultyBreakdown: DifficultyBreakdown;
  subjectBreakdown: SubjectBreakdownItem[];
}

function sqlStringList(values: string[]): SQL {
  return sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );
}

function sqlUuidList(values: string[]): SQL {
  return sql.join(
    values.map((v) => sql`${v}::uuid`),
    sql`, `,
  );
}

function sqlLikeAccentInsensitive(expr: SQL, term: string): SQL {
  const folded = stripAccentsLower(term);
  const pattern = `%${escapeLikePattern(folded)}%`;
  return sql`${sqlAccentFold(expr)} LIKE ${pattern} ESCAPE '\\'`;
}

function sqlNormalizedAnswerExpr(expr: SQL): SQL {
  return sql`CASE
    WHEN upper(trim(coalesce(${expr}, ''))) IN ('TRUE', 'C', 'CERTO') THEN 'C'
    WHEN upper(trim(coalesce(${expr}, ''))) IN ('FALSE', 'E', 'ERRADO') THEN 'E'
    ELSE upper(trim(coalesce(${expr}, '')))
  END`;
}

interface ResolvedTaxonomyFilter {
  subjectIds: string[];
  subjectNormalizedNames: string[];
  topicNodeIds: string[];
  topicNormalizedNames: string[];
  hasAnyInput: boolean;
}

/**
 * Resolve IDs (usuario ou canonico) e nomes de materias/assuntos, expandindo todos
 * os descendentes recursivamente via `topic_node_closure` e `canonical_topic_nodes`.
 */
async function resolveTaxonomyFilter(
  db: AppDatabase,
  rawSubjects: string[],
  rawTopics: string[],
): Promise<ResolvedTaxonomyFilter> {
  const hasAnyInput = rawSubjects.length > 0 || rawTopics.length > 0;
  if (!hasAnyInput) {
    return {
      subjectIds: [],
      subjectNormalizedNames: [],
      topicNodeIds: [],
      topicNormalizedNames: [],
      hasAnyInput: false,
    };
  }

  const subjectIds = new Set<string>();
  const subjectNormalizedNames = new Set<string>();
  const topicNodeIds = new Set<string>();
  const topicNormalizedNames = new Set<string>();

  const subjUuids = rawSubjects.filter(isUuid);
  const subjNames = rawSubjects.filter((s) => !isUuid(s)).map(stripAccentsLower).filter(Boolean);
  for (const n of subjNames) subjectNormalizedNames.add(n);

  const topicUuids = rawTopics.filter(isUuid);
  const topicNames = rawTopics.filter((t) => !isUuid(t)).map(stripAccentsLower).filter(Boolean);
  for (const n of topicNames) topicNormalizedNames.add(n);

  const [canonicalSubjRows, userSubjRows, canonicalTopicRows, userTopicByIdRows, userTopicByNameRows] =
    await Promise.all([
      subjUuids.length > 0
        ? db
            .select({ id: canonicalSubjects.id, normalizedName: canonicalSubjects.normalizedName })
            .from(canonicalSubjects)
            .where(inArray(canonicalSubjects.id, subjUuids))
        : Promise.resolve([]),
      subjUuids.length > 0
        ? db
            .select({ id: subjects.id, normalizedName: subjects.normalizedName })
            .from(subjects)
            .where(inArray(subjects.id, subjUuids))
        : Promise.resolve([]),
      rawTopics.length > 0
        ? db
            .select({
              id: canonicalTopicNodes.id,
              parentId: canonicalTopicNodes.parentId,
              normalizedName: canonicalTopicNodes.normalizedName,
            })
            .from(canonicalTopicNodes)
        : Promise.resolve([]),
      topicUuids.length > 0
        ? db
            .select({ id: topicNodes.id, normalizedName: topicNodes.normalizedName })
            .from(topicNodes)
            .where(inArray(topicNodes.id, topicUuids))
        : Promise.resolve([]),
      topicNames.length > 0
        ? db
            .select({ id: topicNodes.id, normalizedName: topicNodes.normalizedName })
            .from(topicNodes)
            .where(inArray(topicNodes.normalizedName, topicNames))
        : Promise.resolve([]),
    ]);

  for (const s of userSubjRows) {
    subjectIds.add(s.id);
    subjectNormalizedNames.add(s.normalizedName);
  }
  for (const s of canonicalSubjRows) {
    subjectNormalizedNames.add(s.normalizedName);
  }

  // Semeia IDs de topic_nodes para expansao via closure
  const seedUserTopicIds = new Set<string>();
  for (const t of userTopicByIdRows) {
    seedUserTopicIds.add(t.id);
    topicNodeIds.add(t.id);
    topicNormalizedNames.add(t.normalizedName);
  }
  for (const t of userTopicByNameRows) {
    seedUserTopicIds.add(t.id);
    topicNodeIds.add(t.id);
    topicNormalizedNames.add(t.normalizedName);
  }

  // Expansao recursiva em canonical_topic_nodes (caminhando filhos em memoria)
  if (canonicalTopicRows.length > 0) {
    const childrenByParent = new Map<string, string[]>();
    const nodeById = new Map(canonicalTopicRows.map((n) => [n.id, n]));
    for (const n of canonicalTopicRows) {
      if (n.parentId) {
        const list = childrenByParent.get(n.parentId) ?? [];
        list.push(n.id);
        childrenByParent.set(n.parentId, list);
      }
    }

    const topicUuidSet = new Set(topicUuids.map((u) => u.toLowerCase()));
    const topicNameSet = new Set(topicNames);
    const queue: string[] = [];
    const visitedCanonical = new Set<string>();

    for (const n of canonicalTopicRows) {
      if (topicUuidSet.has(n.id.toLowerCase()) || topicNameSet.has(n.normalizedName)) {
        queue.push(n.id);
      }
    }

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visitedCanonical.has(cur)) continue;
      visitedCanonical.add(cur);
      const node = nodeById.get(cur);
      if (node) {
        topicNormalizedNames.add(node.normalizedName);
      }
      for (const childId of childrenByParent.get(cur) ?? []) {
        if (!visitedCanonical.has(childId)) queue.push(childId);
      }
    }
  }

  // Busca todos os descendentes dos topic_nodes encontrados via topic_node_closure
  const closureSeed = Array.from(seedUserTopicIds);
  if (closureSeed.length > 0) {
    const closureRows = await db
      .select({ descendantId: topicNodeClosure.descendantId })
      .from(topicNodeClosure)
      .where(inArray(topicNodeClosure.ancestorId, closureSeed));
    for (const r of closureRows) {
      topicNodeIds.add(r.descendantId);
    }
  }

  // Se surgiram novos normalizedNames da arvore canonica, garante tambem seus topic_nodes equivalentes e descendentes
  const expandedNames = Array.from(topicNormalizedNames);
  if (expandedNames.length > 0) {
    const matchedNodes = await db
      .select({ id: topicNodes.id })
      .from(topicNodes)
      .where(inArray(topicNodes.normalizedName, expandedNames));
    const newlyFound = matchedNodes.map((n) => n.id).filter((id) => !topicNodeIds.has(id));
    if (newlyFound.length > 0) {
      for (const id of newlyFound) topicNodeIds.add(id);
      const extraClosure = await db
        .select({ descendantId: topicNodeClosure.descendantId })
        .from(topicNodeClosure)
        .where(inArray(topicNodeClosure.ancestorId, newlyFound));
      for (const r of extraClosure) topicNodeIds.add(r.descendantId);
    }
  }

  return {
    subjectIds: Array.from(subjectIds),
    subjectNormalizedNames: Array.from(subjectNormalizedNames),
    topicNodeIds: Array.from(topicNodeIds),
    topicNormalizedNames: Array.from(topicNormalizedNames),
    hasAnyInput: true,
  };
}

/**
 * Expande slugs/IDs de AREA recursivamente quando uma pasta-pai for selecionada.
 */
async function resolveAreaSlugs(db: AppDatabase, rawAreas: string[]): Promise<string[]> {
  if (rawAreas.length === 0) return [];
  await ensureFilterCatalogSeeded(db);

  const items = await db
    .select({
      id: filterCatalogItems.id,
      parentId: filterCatalogItems.parentId,
      slug: filterCatalogItems.slug,
      name: filterCatalogItems.name,
    })
    .from(filterCatalogItems)
    .where(eq(filterCatalogItems.category, 'AREA'));

  const childrenByParent = new Map<string, string[]>();
  const itemById = new Map(items.map((i) => [i.id, i]));
  for (const item of items) {
    if (item.parentId) {
      const list = childrenByParent.get(item.parentId) ?? [];
      list.push(item.id);
      childrenByParent.set(item.parentId, list);
    }
  }

  const resolvedSlugs = new Set<string>();
  const queue: string[] = [];

  for (const raw of rawAreas) {
    const trimmed = raw.trim();
    const folded = stripAccentsLower(trimmed);
    const asSlug = folded.replace(/\s+/g, '-');
    resolvedSlugs.add(asSlug);
    resolvedSlugs.add(folded);

    for (const item of items) {
      if (
        item.id.toLowerCase() === trimmed.toLowerCase() ||
        item.slug.toLowerCase() === asSlug ||
        stripAccentsLower(item.name) === folded
      ) {
        queue.push(item.id);
      }
    }
  }

  const visited = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const item = itemById.get(cur);
    if (item) {
      resolvedSlugs.add(item.slug.toLowerCase());
    }
    for (const childId of childrenByParent.get(cur) ?? []) {
      if (!visited.has(childId)) queue.push(childId);
    }
  }

  return Array.from(resolvedSlugs);
}

function buildTaxonomyMatchSql(resolved: ResolvedTaxonomyFilter): SQL | null {
  const parts: SQL[] = [];
  if (resolved.subjectIds.length > 0) {
    parts.push(sql`qc.subject_id IN (${sqlUuidList(resolved.subjectIds)})`);
  }
  if (resolved.subjectNormalizedNames.length > 0) {
    parts.push(
      sql`EXISTS (
        SELECT 1 FROM ${subjects} s
        WHERE s.id = qc.subject_id
          AND s.normalized_name IN (${sqlStringList(resolved.subjectNormalizedNames)})
      )`,
    );
  }
  if (resolved.topicNodeIds.length > 0) {
    parts.push(sql`qc.topic_node_id IN (${sqlUuidList(resolved.topicNodeIds)})`);
  }
  if (resolved.topicNormalizedNames.length > 0) {
    parts.push(
      sql`EXISTS (
        SELECT 1 FROM ${topicNodes} tn
        WHERE tn.id = qc.topic_node_id
          AND tn.normalized_name IN (${sqlStringList(resolved.topicNormalizedNames)})
      )`,
    );
  }
  if (parts.length === 0) return null;
  return sql`(${sql.join(parts, sql` OR `)})`;
}

function buildRegionPredicateSql(rawItems: NotebookFilters['regions']['include']): SQL | null {
  const parsed = rawItems.map(parseRegionFilterItem).filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (parsed.length === 0) return null;

  const orParts: SQL[] = parsed.map((r) => {
    const andParts: SQL[] = [];
    if (r.sphere) {
      andParts.push(sql`upper(coalesce(e.sphere, '')) = ${r.sphere}`);
    }
    if (r.stateUf) {
      andParts.push(sql`upper(coalesce(e.state_uf, '')) = ${r.stateUf}`);
    }
    if (r.municipality) {
      andParts.push(sqlLikeAccentInsensitive(sql`e.municipality`, r.municipality));
    }
    return sql`(${sql.join(andParts, sql` AND `)})`;
  });

  return sql`(${sql.join(orParts, sql` OR `)})`;
}

/**
 * Constroi as condicoes SQL combinadas dos 11 filtros sobre `qb_questions`.
 * Todas as checagens de ocorrencias/classificacoes/historico usam EXISTS/NOT EXISTS
 * para nunca multiplicar linhas nem distorcer contagens.
 */
export async function buildFilterConditions(
  db: AppDatabase,
  ctx: NotebookTenantContext,
  rawFilters: NotebookFiltersInput,
): Promise<SQL[]> {
  const filters = NotebookFiltersSchema.parse(rawFilters ?? {});

  const [includeTax, excludeTax, includeAreaSlugs, excludeAreaSlugs] = await Promise.all([
    resolveTaxonomyFilter(db, filters.subjects.include, filters.topicNodes.include),
    resolveTaxonomyFilter(db, filters.subjects.exclude, filters.topicNodes.exclude),
    resolveAreaSlugs(db, filters.areas.include),
    resolveAreaSlugs(db, filters.areas.exclude),
  ]);

  const conditions: SQL[] = [];

  // 1. Materias / Assuntos (include/exclude hierarquico recursivo)
  if (includeTax.hasAnyInput) {
    const matchSql = buildTaxonomyMatchSql(includeTax);
    if (matchSql) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${questionClassifications} qc
            ON qc.exam_question_id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND ${matchSql}
        )`,
      );
    } else {
      conditions.push(sql`1 = 0`);
    }
  }

  if (excludeTax.hasAnyInput) {
    const matchSql = buildTaxonomyMatchSql(excludeTax);
    if (matchSql) {
      conditions.push(
        sql`NOT EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${questionClassifications} qc
            ON qc.exam_question_id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND ${matchSql}
        )`,
      );
    }
  }

  // 2. Bancas (normalizacao de aliases)
  if (filters.boards.include.length > 0) {
    const aliases = expandBoardAliases(filters.boards.include);
    const list = sqlStringList(aliases);
    conditions.push(
      sql`(
        ${sqlAccentFold(sql`${qbQuestions.board}`)} IN (${list})
        OR (
          ${qbQuestions.board} IS NULL
          AND EXISTS (
            SELECT 1 FROM ${qbQuestionOccurrences} occ
            INNER JOIN ${exams} e ON e.id = occ.exam_id
            WHERE occ.question_id = ${qbQuestions.id}
              AND ${sqlAccentFold(sql`e.board`)} IN (${list})
          )
        )
      )`,
    );
  }
  if (filters.boards.exclude.length > 0) {
    const aliases = expandBoardAliases(filters.boards.exclude);
    const list = sqlStringList(aliases);
    conditions.push(
      sql`(
        ${qbQuestions.board} IS NULL
        OR ${sqlAccentFold(sql`${qbQuestions.board}`)} NOT IN (${list})
      )`,
    );
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND ${qbQuestions.board} IS NULL
          AND ${sqlAccentFold(sql`e.board`)} IN (${list})
      )`,
    );
  }

  // 3. Orgaos e Cargos (suporta formato simples ou hierarquico "ORGAO::CARGO")
  if (filters.organs.include.length > 0) {
    const parts = filters.organs.include.map((organ) =>
      sql`(
        ${sqlLikeAccentInsensitive(sql`${qbQuestions.institution}`, organ)}
        OR ${sqlLikeAccentInsensitive(sql`${qbQuestions.contestName}`, organ)}
        OR EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${exams} e ON e.id = occ.exam_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND (
              ${sqlLikeAccentInsensitive(sql`e.institution`, organ)}
              OR ${sqlLikeAccentInsensitive(sql`e.contest_name`, organ)}
            )
        )
      )`,
    );
    conditions.push(sql`(${sql.join(parts, sql` OR `)})`);
  }
  if (filters.organs.exclude.length > 0) {
    for (const organ of filters.organs.exclude) {
      conditions.push(
        sql`NOT (
          ${sqlLikeAccentInsensitive(sql`${qbQuestions.institution}`, organ)}
          OR ${sqlLikeAccentInsensitive(sql`${qbQuestions.contestName}`, organ)}
          OR EXISTS (
            SELECT 1 FROM ${qbQuestionOccurrences} occ
            INNER JOIN ${exams} e ON e.id = occ.exam_id
            WHERE occ.question_id = ${qbQuestions.id}
              AND (
                ${sqlLikeAccentInsensitive(sql`e.institution`, organ)}
                OR ${sqlLikeAccentInsensitive(sql`e.contest_name`, organ)}
              )
          )
        )`,
      );
    }
  }

  if (filters.roles.include.length > 0) {
    const parts = filters.roles.include.map((rawRole) => {
      if (rawRole.includes('::')) {
        const [organPart, rolePart] = rawRole.split('::').map((s) => s.trim());
        return sql`(
          (
            ${sqlLikeAccentInsensitive(sql`${qbQuestions.institution}`, organPart ?? '')}
            OR ${sqlLikeAccentInsensitive(sql`${qbQuestions.contestName}`, organPart ?? '')}
          )
          AND ${sqlLikeAccentInsensitive(sql`${qbQuestions.positionName}`, rolePart ?? '')}
        )`;
      }
      return sqlLikeAccentInsensitive(sql`${qbQuestions.positionName}`, rawRole);
    });
    conditions.push(sql`(${sql.join(parts, sql` OR `)})`);
  }
  if (filters.roles.exclude.length > 0) {
    for (const rawRole of filters.roles.exclude) {
      if (rawRole.includes('::')) {
        const [organPart, rolePart] = rawRole.split('::').map((s) => s.trim());
        conditions.push(
          sql`NOT (
            (
              ${sqlLikeAccentInsensitive(sql`${qbQuestions.institution}`, organPart ?? '')}
              OR ${sqlLikeAccentInsensitive(sql`${qbQuestions.contestName}`, organPart ?? '')}
            )
            AND ${sqlLikeAccentInsensitive(sql`${qbQuestions.positionName}`, rolePart ?? '')}
          )`,
        );
      } else {
        conditions.push(
          sql`NOT ${sqlLikeAccentInsensitive(sql`${qbQuestions.positionName}`, rawRole)}`,
        );
      }
    }
  }

  // 4. Anos
  if (filters.years.include.length > 0) {
    const yearList = sql.join(
      filters.years.include.map((y) => sql`${y}::int`),
      sql`, `,
    );
    conditions.push(
      sql`(
        ${qbQuestions.examYear} IN (${yearList})
        OR (
          ${qbQuestions.examYear} IS NULL
          AND EXISTS (
            SELECT 1 FROM ${qbQuestionOccurrences} occ
            INNER JOIN ${exams} e ON e.id = occ.exam_id
            WHERE occ.question_id = ${qbQuestions.id}
              AND e.exam_year IN (${yearList})
          )
        )
      )`,
    );
  }
  if (filters.years.exclude.length > 0) {
    const yearList = sql.join(
      filters.years.exclude.map((y) => sql`${y}::int`),
      sql`, `,
    );
    conditions.push(
      sql`(${qbQuestions.examYear} IS NULL OR ${qbQuestions.examYear} NOT IN (${yearList}))`,
    );
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND ${qbQuestions.examYear} IS NULL
          AND e.exam_year IN (${yearList})
      )`,
    );
  }

  // 5. Areas (recursivo para pastas-pai)
  if (includeAreaSlugs.length > 0) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND lower(coalesce(e.area_slug, '')) IN (${sqlStringList(includeAreaSlugs)})
      )`,
    );
  }
  if (excludeAreaSlugs.length > 0) {
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND lower(coalesce(e.area_slug, '')) IN (${sqlStringList(excludeAreaSlugs)})
      )`,
    );
  }

  // 6. Escolaridade
  if (filters.educationLevels.include.length > 0) {
    const levels = filters.educationLevels.include.map((v) => stripAccentsLower(v).replace(/\s+/g, '-'));
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND replace(${sqlAccentFold(sql`e.education_level`)}, ' ', '-') IN (${sqlStringList(levels)})
      )`,
    );
  }
  if (filters.educationLevels.exclude.length > 0) {
    const levels = filters.educationLevels.exclude.map((v) => stripAccentsLower(v).replace(/\s+/g, '-'));
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND replace(${sqlAccentFold(sql`e.education_level`)}, ' ', '-') IN (${sqlStringList(levels)})
      )`,
    );
  }

  // 7. Formacao
  if (filters.degrees.include.length > 0) {
    const slugs = filters.degrees.include.map((v) => stripAccentsLower(v).replace(/\s+/g, '-'));
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND replace(${sqlAccentFold(sql`e.degree_slug`)}, ' ', '-') IN (${sqlStringList(slugs)})
      )`,
    );
  }
  if (filters.degrees.exclude.length > 0) {
    const slugs = filters.degrees.exclude.map((v) => stripAccentsLower(v).replace(/\s+/g, '-'));
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND replace(${sqlAccentFold(sql`e.degree_slug`)}, ' ', '-') IN (${sqlStringList(slugs)})
      )`,
    );
  }

  // 8. Regiao (sphere, state_uf, municipality)
  const includeRegionSql = buildRegionPredicateSql(filters.regions.include);
  if (includeRegionSql) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND ${includeRegionSql}
      )`,
    );
  }
  const excludeRegionSql = buildRegionPredicateSql(filters.regions.exclude);
  if (excludeRegionSql) {
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${exams} e ON e.id = occ.exam_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND ${excludeRegionSql}
      )`,
    );
  }

  // 9. Favoritas (estritamente isolado por tenant_id + user_id)
  if (filters.favorites === 'ONLY_FAVORITES') {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${userQuestionStates} uqs
        WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
          AND uqs.user_id = ${ctx.userId}::uuid
          AND uqs.question_id = ${qbQuestions.id}
          AND uqs.is_favorite = true
      )`,
    );
  } else if (filters.favorites === 'EXCLUDE_FAVORITES') {
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${userQuestionStates} uqs
        WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
          AND uqs.user_id = ${ctx.userId}::uuid
          AND uqs.question_id = ${qbQuestions.id}
          AND uqs.is_favorite = true
      )`,
    );
  }

  // 10. Termos no enunciado e alternativas (case-insensitive & accent-insensitive)
  const searchableTextExpr = sql`coalesce(${qbQuestions.statement}, '') || ' ' || coalesce(${qbQuestions.optionsJson}::text, '')`;
  for (const term of filters.statementTerms.include) {
    conditions.push(sqlLikeAccentInsensitive(searchableTextExpr, term));
  }
  for (const term of filters.statementTerms.exclude) {
    conditions.push(sql`NOT ${sqlLikeAccentInsensitive(searchableTextExpr, term)}`);
  }

  // 11. Opcoes avancadas
  const opts = filters.options;

  if (opts.removeAnnulled) {
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbAnswerKeyItems} aki
        INNER JOIN ${qbAnswerKeyVersions} akv ON akv.id = aki.answer_key_version_id
        WHERE aki.question_id = ${qbQuestions.id}
          AND akv.is_current = true
          AND aki.is_void = true
      )`,
    );
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${qbQuestionOccurrences} occ
        INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
        WHERE occ.question_id = ${qbQuestions.id}
          AND eq.is_void = true
      )`,
    );
  }

  if (opts.removeOutdated) {
    conditions.push(eq(qbQuestions.isOutdated, false));
  }

  if (opts.commentary === 'HAS_AI_COMMENTARY') {
    conditions.push(sql`length(trim(coalesce(${qbQuestions.aiCommentary}, ''))) > 0`);
  } else if (opts.commentary === 'HAS_PERSONAL_NOTE') {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${userQuestionStates} uqs
        WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
          AND uqs.user_id = ${ctx.userId}::uuid
          AND uqs.question_id = ${qbQuestions.id}
          AND length(trim(coalesce(uqs.personal_note, ''))) > 0
      )`,
    );
  } else if (opts.commentary === 'HAS_COMMENTARY') {
    conditions.push(
      sql`(
        length(trim(coalesce(${qbQuestions.aiCommentary}, ''))) > 0
        OR EXISTS (
          SELECT 1 FROM ${userQuestionStates} uqs
          WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
            AND uqs.user_id = ${ctx.userId}::uuid
            AND uqs.question_id = ${qbQuestions.id}
            AND length(trim(coalesce(uqs.personal_note, ''))) > 0
        )
      )`,
    );
  }

  if (opts.difficulties.length > 0) {
    conditions.push(inArray(qbQuestions.difficultyLevel, opts.difficulties));
  }

  if (opts.questionTypes.length > 0) {
    const dbTypes = new Set<string>();
    for (const t of opts.questionTypes) {
      if (t === 'TRUE_FALSE') {
        dbTypes.add('TRUE_FALSE');
      } else {
        dbTypes.add('SINGLE_CHOICE');
        dbTypes.add('MULTIPLE_CHOICE');
      }
    }
    conditions.push(inArray(qbQuestions.questionType, Array.from(dbTypes)));
  }

  if (opts.expectedAnswer === 'C' || opts.expectedAnswer === 'E') {
    const target = opts.expectedAnswer;
    conditions.push(
      sql`(
        EXISTS (
          SELECT 1 FROM ${qbAnswerKeyItems} aki
          INNER JOIN ${qbAnswerKeyVersions} akv ON akv.id = aki.answer_key_version_id
          WHERE aki.question_id = ${qbQuestions.id}
            AND akv.is_current = true
            AND aki.is_void = false
            AND ${sqlNormalizedAnswerExpr(sql`aki.accepted_answer_json->>'value'`)} = ${target}
        )
        OR EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND eq.is_void = false
            AND ${sqlNormalizedAnswerExpr(sql`eq.official_answer`)} = ${target}
        )
      )`,
    );
  }

  if (opts.resolutionStatus.length > 0) {
    const hasUqsAttemptSql = sql`EXISTS (
      SELECT 1 FROM ${userQuestionStates} uqs
      WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
        AND uqs.user_id = ${ctx.userId}::uuid
        AND uqs.question_id = ${qbQuestions.id}
        AND uqs.attempts_count > 0
        AND uqs.last_is_correct IS NOT NULL
    )`;

    const hasUqrAttemptSql = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${userQuestionResponses} uqr
        ON uqr.source_question_id = occ.legacy_exam_question_id
      WHERE occ.question_id = ${qbQuestions.id}
        AND uqr.user_id = ${ctx.userId}::uuid
        AND uqr.answer_state = 'ANSWERED'
    )`;

    const hasExamAttemptSql = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
      WHERE occ.question_id = ${qbQuestions.id}
        AND eq.user_id = ${ctx.userId}::uuid
        AND eq.answer_state = 'ANSWERED'
        AND eq.is_void = false
        AND eq.official_answer IS NOT NULL
    )`;

    const isSolvedSql = sql`(${hasUqsAttemptSql} OR ${hasUqrAttemptSql} OR ${hasExamAttemptSql})`;

    const isCorrectSql = sql`(
      (
        ${hasUqsAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${userQuestionStates} uqs
          WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
            AND uqs.user_id = ${ctx.userId}::uuid
            AND uqs.question_id = ${qbQuestions.id}
            AND uqs.attempts_count > 0
            AND uqs.last_is_correct = true
        )
      )
      OR (
        NOT ${hasUqsAttemptSql}
        AND ${hasUqrAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${userQuestionResponses} uqr
            ON uqr.source_question_id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND uqr.user_id = ${ctx.userId}::uuid
            AND uqr.answer_state = 'ANSWERED'
            AND uqr.outcome = 'CORRECT'
        )
      )
      OR (
        NOT ${hasUqsAttemptSql}
        AND NOT ${hasUqrAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND eq.user_id = ${ctx.userId}::uuid
            AND eq.answer_state = 'ANSWERED'
            AND eq.is_void = false
            AND eq.official_answer IS NOT NULL
            AND ${sqlNormalizedAnswerExpr(sql`eq.selected_answer`)} = ${sqlNormalizedAnswerExpr(sql`eq.official_answer`)}
        )
      )
    )`;

    const isWrongSql = sql`(
      (
        ${hasUqsAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${userQuestionStates} uqs
          WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
            AND uqs.user_id = ${ctx.userId}::uuid
            AND uqs.question_id = ${qbQuestions.id}
            AND uqs.attempts_count > 0
            AND uqs.last_is_correct = false
        )
      )
      OR (
        NOT ${hasUqsAttemptSql}
        AND ${hasUqrAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${userQuestionResponses} uqr
            ON uqr.source_question_id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND uqr.user_id = ${ctx.userId}::uuid
            AND uqr.answer_state = 'ANSWERED'
            AND uqr.outcome = 'INCORRECT'
        )
      )
      OR (
        NOT ${hasUqsAttemptSql}
        AND NOT ${hasUqrAttemptSql}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${qbQuestions.id}
            AND eq.user_id = ${ctx.userId}::uuid
            AND eq.answer_state = 'ANSWERED'
            AND eq.is_void = false
            AND eq.official_answer IS NOT NULL
            AND ${sqlNormalizedAnswerExpr(sql`eq.selected_answer`)} <> ${sqlNormalizedAnswerExpr(sql`eq.official_answer`)}
        )
      )
    )`;

    for (const status of opts.resolutionStatus) {
      switch (status) {
        case 'EXCLUDE_CORRECT':
          conditions.push(sql`NOT ${isCorrectSql}`);
          break;
        case 'EXCLUDE_WRONG':
          conditions.push(sql`NOT ${isWrongSql}`);
          break;
        case 'EXCLUDE_SOLVED':
          conditions.push(sql`NOT ${isSolvedSql}`);
          break;
        case 'ONLY_UNSOLVED':
          conditions.push(sql`NOT ${isSolvedSql}`);
          break;
        case 'ONLY_SOLVED':
          conditions.push(isSolvedSql);
          break;
        case 'ONLY_CORRECT':
          conditions.push(isCorrectSql);
          break;
        case 'ONLY_WRONG':
          conditions.push(isWrongSql);
          break;
      }
    }
  }

  return conditions;
}

/**
 * Preview rapido em SQL (Promise.all): contagem total, quebra por dificuldade e top materias.
 */
export async function previewFilteredQuestions(
  db: AppDatabase,
  ctx: NotebookTenantContext,
  rawFilters: NotebookFiltersInput,
): Promise<FilterPreviewResult> {
  const conditions = await buildFilterConditions(db, ctx, rawFilters);
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRows, difficultyRows, subjectRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(qbQuestions)
      .where(whereClause),
    db
      .select({
        level: qbQuestions.difficultyLevel,
        total: sql<number>`count(*)::int`,
      })
      .from(qbQuestions)
      .where(whereClause)
      .groupBy(qbQuestions.difficultyLevel),
    db
      .select({
        subjectName: subjects.name,
        total: sql<number>`count(distinct ${qbQuestions.id})::int`,
      })
      .from(qbQuestions)
      .innerJoin(qbQuestionOccurrences, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
      .innerJoin(
        questionClassifications,
        and(
          eq(questionClassifications.examQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          eq(questionClassifications.isPrimary, true),
        ),
      )
      .innerJoin(subjects, eq(subjects.id, questionClassifications.subjectId))
      .where(whereClause)
      .groupBy(subjects.name)
      .orderBy(sql`count(distinct ${qbQuestions.id}) desc`, asc(subjects.name))
      .limit(20),
  ]);

  const difficultyBreakdown: DifficultyBreakdown = {
    VERY_EASY: 0,
    EASY: 0,
    MEDIUM: 0,
    HARD: 0,
    VERY_HARD: 0,
    UNCLASSIFIED: 0,
  };

  for (const row of difficultyRows) {
    const n = Number(row.total ?? 0);
    if (
      row.level === 'VERY_EASY' ||
      row.level === 'EASY' ||
      row.level === 'MEDIUM' ||
      row.level === 'HARD' ||
      row.level === 'VERY_HARD'
    ) {
      difficultyBreakdown[row.level] += n;
    } else {
      difficultyBreakdown.UNCLASSIFIED += n;
    }
  }

  return {
    totalFound: Number(countRows[0]?.total ?? 0),
    difficultyBreakdown,
    subjectBreakdown: subjectRows.map((r) => ({
      subjectName: r.subjectName,
      count: Number(r.total ?? 0),
    })),
  };
}

/**
 * Seleciona IDs unicos de `qb_questions` respeitando filtros, ordenacao e limite.
 */
export async function selectFilteredQuestionIds(
  db: AppDatabase,
  ctx: NotebookTenantContext,
  rawFilters: NotebookFiltersInput,
  genOptions?: NotebookGenerationOptionsInput,
): Promise<string[]> {
  const conditions = await buildFilterConditions(db, ctx, rawFilters);
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const orderBy = genOptions?.orderBy ?? 'RECENT';
  const limit = genOptions?.limit;

  const orderExprs: SQL[] = (() => {
    switch (orderBy) {
      case 'OLDEST':
        return [
          sql`coalesce(${qbQuestions.examYear}, 9999) asc`,
          sql`${qbQuestions.createdAt} asc`,
          sql`${qbQuestions.id} asc`,
        ];
      case 'RANDOM':
        return [sql`random()`];
      case 'SUBJECT':
        return [
          sql`coalesce((
            SELECT s.name FROM ${qbQuestionOccurrences} occ
            INNER JOIN ${questionClassifications} qc
              ON qc.exam_question_id = occ.legacy_exam_question_id AND qc.is_primary = true
            INNER JOIN ${subjects} s ON s.id = qc.subject_id
            WHERE occ.question_id = ${qbQuestions.id}
            LIMIT 1
          ), 'ZZZ') asc`,
          sql`coalesce(${qbQuestions.examYear}, 0) desc`,
          sql`${qbQuestions.id} asc`,
        ];
      case 'RECENT':
      default:
        return [
          sql`coalesce(${qbQuestions.examYear}, 0) desc`,
          sql`${qbQuestions.createdAt} desc`,
          sql`${qbQuestions.id} asc`,
        ];
    }
  })();

  const baseQuery = db
    .select({ id: qbQuestions.id })
    .from(qbQuestions)
    .where(whereClause)
    .orderBy(...orderExprs);

  const rows = typeof limit === 'number' ? await baseQuery.limit(limit) : await baseQuery;
  return rows.map((r) => r.id);
}
