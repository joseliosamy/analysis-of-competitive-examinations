import 'server-only';
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  examSubjectWeights,
  questionClassifications,
  type SubjectRecord,
  subjects,
  topicNodeClosure,
  type TopicNodeRecord,
  topicNodes,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import { isPgUniqueViolation, TaxonomyError } from './errors';
import {
  buildTaxonomyTreeFromFlat,
  cleanTaxonomyLabel,
  MAX_TAXONOMY_DEPTH,
  normalizeTaxonomyLabel,
  type SubjectTreeDto,
  type TaxonomyBreadcrumbItem,
  type TaxonomySearchResultItem,
} from './normalize';
import {
  createSubjectSchema,
  createTopicNodeSchema,
  moveTopicNodeSchema,
  reorderSubjectsSchema,
  reorderTopicNodesSchema,
  searchTaxonomyQuerySchema,
  updateSubjectSchema,
  updateTopicNodeSchema,
} from './schemas';

export interface TopicNodeDetailDto {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  depth: number;
  directChildrenCount: number;
  descendantCount: number;
  directQuestionCount: number;
  subtreeQuestionCount: number;
  breadcrumb: TaxonomyBreadcrumbItem[];
  fullPath: string;
}

async function acquireUserTaxonomyLock(tx: AppDatabase, userId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`);
}

export class TaxonomyService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async getTaxonomyTree(
    userId: string,
    options: { includeInactive?: boolean; includeCounts?: boolean } = {},
  ): Promise<SubjectTreeDto[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const includeInactive = options.includeInactive ?? true;
    const includeCounts = options.includeCounts ?? true;

    const [subjectRows, topicRows, classificationCounts] = await Promise.all([
      this.db
        .select({
          id: subjects.id,
          name: subjects.name,
          description: subjects.description,
          colorToken: subjects.colorToken,
          sortOrder: subjects.sortOrder,
          archivedAt: subjects.archivedAt,
        })
        .from(subjects)
        .where(
          includeInactive
            ? eq(subjects.userId, validUserId)
            : and(eq(subjects.userId, validUserId), isNull(subjects.archivedAt)),
        )
        .orderBy(asc(subjects.sortOrder), asc(subjects.name)),
      this.db
        .select({
          id: topicNodes.id,
          subjectId: topicNodes.subjectId,
          parentId: topicNodes.parentId,
          name: topicNodes.name,
          description: topicNodes.description,
          sortOrder: topicNodes.sortOrder,
          archivedAt: topicNodes.archivedAt,
        })
        .from(topicNodes)
        .where(
          includeInactive
            ? eq(topicNodes.userId, validUserId)
            : and(eq(topicNodes.userId, validUserId), isNull(topicNodes.archivedAt)),
        )
        .orderBy(asc(topicNodes.sortOrder), asc(topicNodes.name)),
      includeCounts
        ? this.db
            .select({
              subjectId: questionClassifications.subjectId,
              topicNodeId: questionClassifications.topicNodeId,
              count: sql<number>`count(distinct ${questionClassifications.examQuestionId})::int`,
            })
            .from(questionClassifications)
            .where(eq(questionClassifications.userId, validUserId))
            .groupBy(questionClassifications.subjectId, questionClassifications.topicNodeId)
        : Promise.resolve([]),
    ]);

    const directSubjectQuestionCounts = new Map<string, number>();
    const directTopicQuestionCounts = new Map<string, number>();

    for (const row of classificationCounts) {
      const count = Number(row.count) || 0;
      if (row.topicNodeId === null) {
        directSubjectQuestionCounts.set(row.subjectId, count);
      } else {
        directTopicQuestionCounts.set(row.topicNodeId, count);
      }
    }

    return buildTaxonomyTreeFromFlat({
      subjects: subjectRows,
      topics: topicRows,
      directSubjectQuestionCounts,
      directTopicQuestionCounts,
    });
  }

  async listSubjects(userId: string, options: { includeInactive?: boolean } = {}) {
    const validUserId = assertValidUuid(userId, 'userId');
    const includeInactive = options.includeInactive ?? true;

    return this.db
      .select()
      .from(subjects)
      .where(
        includeInactive
          ? eq(subjects.userId, validUserId)
          : and(eq(subjects.userId, validUserId), isNull(subjects.archivedAt)),
      )
      .orderBy(asc(subjects.sortOrder), asc(subjects.name));
  }

  async createSubject(userId: string, rawInput: unknown): Promise<SubjectRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const input = createSubjectSchema.parse(rawInput);
    const cleanedName = cleanTaxonomyLabel(input.name);
    const normalizedName = normalizeTaxonomyLabel(cleanedName);

    try {
      return await withTransaction(this.db, async (tx) => {
        await acquireUserTaxonomyLock(tx, validUserId);

        const [existing] = await tx
          .select()
          .from(subjects)
          .where(and(eq(subjects.userId, validUserId), eq(subjects.normalizedName, normalizedName)))
          .limit(1);

        if (existing) {
          throw new TaxonomyError(
            'DUPLICATE_CATEGORY',
            409,
            `Ja existe uma materia equivalente cadastrada: "${existing.name}".`,
            {
              existingNode: {
                kind: 'SUBJECT',
                id: existing.id,
                subjectId: existing.id,
                name: existing.name,
              },
            },
          );
        }

        const [maxOrderRow] = await tx
          .select({ maxOrder: sql<number>`coalesce(max(${subjects.sortOrder}), -1)::int` })
          .from(subjects)
          .where(eq(subjects.userId, validUserId));

        const nextSortOrder = (Number(maxOrderRow?.maxOrder ?? -1) || -1) + 1;

        const [created] = await tx
          .insert(subjects)
          .values({
            userId: validUserId,
            name: cleanedName,
            normalizedName,
            description: input.description ?? null,
            colorToken: input.colorToken ?? null,
            sortOrder: nextSortOrder,
          })
          .returning();

        if (!created) {
          throw new Error('Falha ao criar materia.');
        }

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'SUBJECT',
            entityId: created.id,
            action: 'CREATE_SUBJECT',
            afterJson: { name: created.name, sortOrder: created.sortOrder },
          },
          tx,
        );

        return created;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new TaxonomyError(
          'DUPLICATE_CATEGORY',
          409,
          `Ja existe uma materia equivalente a "${cleanedName}".`,
        );
      }
      throw error;
    }
  }

  async updateSubject(
    userId: string,
    subjectId: string,
    rawInput: unknown,
  ): Promise<SubjectRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validSubjectId = assertValidUuid(subjectId, 'subjectId');
    const input = updateSubjectSchema.parse(rawInput);

    try {
      return await withTransaction(this.db, async (tx) => {
        await acquireUserTaxonomyLock(tx, validUserId);

        const [current] = await tx
          .select()
          .from(subjects)
          .where(and(eq(subjects.id, validSubjectId), eq(subjects.userId, validUserId)))
          .limit(1);

        if (!current) {
          throw new TaxonomyError(
            'NOT_FOUND',
            404,
            'Materia nao encontrada ou sem permissao de acesso.',
          );
        }

        const nextName = input.name !== undefined ? cleanTaxonomyLabel(input.name) : current.name;
        const nextNormalized = normalizeTaxonomyLabel(nextName);

        if (nextNormalized !== current.normalizedName) {
          const [duplicate] = await tx
            .select()
            .from(subjects)
            .where(
              and(
                eq(subjects.userId, validUserId),
                eq(subjects.normalizedName, nextNormalized),
                ne(subjects.id, validSubjectId),
              ),
            )
            .limit(1);

          if (duplicate) {
            throw new TaxonomyError(
              'DUPLICATE_CATEGORY',
              409,
              `Ja existe outra materia equivalente: "${duplicate.name}".`,
              {
                existingNode: {
                  kind: 'SUBJECT',
                  id: duplicate.id,
                  subjectId: duplicate.id,
                  name: duplicate.name,
                },
              },
            );
          }
        }

        const nextArchivedAt =
          input.isActive === undefined
            ? current.archivedAt
            : input.isActive
              ? null
              : (current.archivedAt ?? new Date());

        const [updated] = await tx
          .update(subjects)
          .set({
            name: nextName,
            normalizedName: nextNormalized,
            description: input.description !== undefined ? input.description : current.description,
            colorToken: input.colorToken !== undefined ? input.colorToken : current.colorToken,
            archivedAt: nextArchivedAt,
            updatedAt: new Date(),
          })
          .where(and(eq(subjects.id, validSubjectId), eq(subjects.userId, validUserId)))
          .returning();

        if (!updated) {
          throw new TaxonomyError('NOT_FOUND', 404, 'Materia nao encontrada.');
        }

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'SUBJECT',
            entityId: updated.id,
            action: 'UPDATE_SUBJECT',
            beforeJson: {
              name: current.name,
              description: current.description,
              isActive: current.archivedAt === null,
            },
            afterJson: {
              name: updated.name,
              description: updated.description,
              isActive: updated.archivedAt === null,
            },
          },
          tx,
        );

        return updated;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new TaxonomyError(
          'DUPLICATE_CATEGORY',
          409,
          'Ja existe outra materia equivalente cadastrada.',
        );
      }
      throw error;
    }
  }

  async reorderSubjects(userId: string, rawInput: unknown): Promise<{ updatedCount: number }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const { orderedIds } = reorderSubjectsSchema.parse(rawInput);

    return withTransaction(this.db, async (tx) => {
      await acquireUserTaxonomyLock(tx, validUserId);

      const ownedRows = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.userId, validUserId), inArray(subjects.id, orderedIds)));

      if (ownedRows.length !== new Set(orderedIds).size) {
        throw new TaxonomyError(
          'NOT_FOUND',
          404,
          'Uma ou mais materias informadas nao foram encontradas.',
        );
      }

      for (let index = 0; index < orderedIds.length; index += 1) {
        const id = orderedIds[index]!;
        await tx
          .update(subjects)
          .set({ sortOrder: index, updatedAt: new Date() })
          .where(and(eq(subjects.id, id), eq(subjects.userId, validUserId)));
      }

      return { updatedCount: orderedIds.length };
    });
  }

  async deleteSubject(userId: string, subjectId: string): Promise<{ deletedId: string }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validSubjectId = assertValidUuid(subjectId, 'subjectId');

    return withTransaction(this.db, async (tx) => {
      await acquireUserTaxonomyLock(tx, validUserId);

      const [existing] = await tx
        .select()
        .from(subjects)
        .where(and(eq(subjects.id, validSubjectId), eq(subjects.userId, validUserId)))
        .limit(1);

      if (!existing) {
        throw new TaxonomyError(
          'NOT_FOUND',
          404,
          'Materia nao encontrada ou sem permissao de acesso.',
        );
      }

      const [childrenRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(topicNodes)
        .where(and(eq(topicNodes.userId, validUserId), eq(topicNodes.subjectId, validSubjectId)));

      const [questionsRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(questionClassifications)
        .where(
          and(
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.subjectId, validSubjectId),
          ),
        );

      const [weightsRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(examSubjectWeights)
        .where(eq(examSubjectWeights.subjectId, validSubjectId));

      const childrenCount = Number(childrenRow?.count ?? 0);
      const questionCount = Number(questionsRow?.count ?? 0);
      const weightCount = Number(weightsRow?.count ?? 0);

      if (childrenCount > 0 || questionCount > 0 || weightCount > 0) {
        throw new TaxonomyError(
          'DEPENDENCY_EXISTS',
          409,
          'Nao e possivel excluir esta materia porque ela possui assuntos ou registros vinculados. Desative-a para preservar o historico.',
          {
            dependencies: { childrenCount, questionCount, weightCount },
          },
        );
      }

      await tx
        .delete(subjects)
        .where(and(eq(subjects.id, validSubjectId), eq(subjects.userId, validUserId)));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'SUBJECT',
          entityId: existing.id,
          action: 'DELETE_SUBJECT',
          beforeJson: { name: existing.name },
        },
        tx,
      );

      return { deletedId: existing.id };
    });
  }

  async listChildren(
    userId: string,
    subjectId: string,
    parentId: string | null,
    options: { includeInactive?: boolean } = {},
  ): Promise<TopicNodeRecord[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validSubjectId = assertValidUuid(subjectId, 'subjectId');
    const validParentId = parentId ? assertValidUuid(parentId, 'parentId') : null;
    const includeInactive = options.includeInactive ?? true;

    return this.db
      .select()
      .from(topicNodes)
      .where(
        and(
          eq(topicNodes.userId, validUserId),
          eq(topicNodes.subjectId, validSubjectId),
          validParentId ? eq(topicNodes.parentId, validParentId) : isNull(topicNodes.parentId),
          includeInactive ? undefined : isNull(topicNodes.archivedAt),
        ),
      )
      .orderBy(asc(topicNodes.sortOrder), asc(topicNodes.name));
  }

  async getTopicNodeDetail(userId: string, nodeId: string): Promise<TopicNodeDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validNodeId = assertValidUuid(nodeId, 'nodeId');

    const [node] = await this.db
      .select()
      .from(topicNodes)
      .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
      .limit(1);

    if (!node) {
      throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado ou sem permissao.');
    }

    const [subject] = await this.db
      .select()
      .from(subjects)
      .where(and(eq(subjects.id, node.subjectId), eq(subjects.userId, validUserId)))
      .limit(1);

    if (!subject) {
      throw new TaxonomyError('NOT_FOUND', 404, 'Materia associada nao encontrada.');
    }

    // Reconstroi ancestrais a partir da topic_node_closure ordenada por profundidade decrescente
    const ancestorRows = await this.db
      .select({
        id: topicNodes.id,
        name: topicNodes.name,
        depthFromNode: topicNodeClosure.depth,
      })
      .from(topicNodeClosure)
      .innerJoin(topicNodes, eq(topicNodes.id, topicNodeClosure.ancestorId))
      .where(
        and(eq(topicNodeClosure.descendantId, validNodeId), eq(topicNodes.userId, validUserId)),
      )
      .orderBy(sql`${topicNodeClosure.depth} DESC`);

    const breadcrumb: TaxonomyBreadcrumbItem[] = [
      { kind: 'SUBJECT', id: subject.id, name: subject.name },
      ...ancestorRows.map((anc) => ({
        kind: 'TOPIC' as const,
        id: anc.id,
        name: anc.name,
      })),
    ];

    const [directChildrenRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(topicNodes)
      .where(and(eq(topicNodes.userId, validUserId), eq(topicNodes.parentId, validNodeId)));

    const [descendantsRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(topicNodeClosure)
      .where(and(eq(topicNodeClosure.ancestorId, validNodeId), sql`${topicNodeClosure.depth} > 0`));

    const [directQuestionsRow] = await this.db
      .select({
        count: sql<number>`count(distinct ${questionClassifications.examQuestionId})::int`,
      })
      .from(questionClassifications)
      .where(
        and(
          eq(questionClassifications.userId, validUserId),
          eq(questionClassifications.topicNodeId, validNodeId),
        ),
      );

    const [subtreeQuestionsRow] = await this.db
      .select({
        count: sql<number>`count(distinct ${questionClassifications.examQuestionId})::int`,
      })
      .from(topicNodeClosure)
      .innerJoin(
        questionClassifications,
        eq(questionClassifications.topicNodeId, topicNodeClosure.descendantId),
      )
      .where(
        and(
          eq(topicNodeClosure.ancestorId, validNodeId),
          eq(questionClassifications.userId, validUserId),
        ),
      );

    return {
      id: node.id,
      subjectId: node.subjectId,
      parentId: node.parentId,
      name: node.name,
      description: node.description,
      sortOrder: node.sortOrder,
      isActive: node.archivedAt === null,
      depth: ancestorRows.length,
      directChildrenCount: Number(directChildrenRow?.count ?? 0),
      descendantCount: Number(descendantsRow?.count ?? 0),
      directQuestionCount: Number(directQuestionsRow?.count ?? 0),
      subtreeQuestionCount: Number(subtreeQuestionsRow?.count ?? 0),
      breadcrumb,
      fullPath: breadcrumb.map((item) => item.name).join(' > '),
    };
  }

  async createTopicNode(userId: string, rawInput: unknown): Promise<TopicNodeRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const input = createTopicNodeSchema.parse(rawInput);
    const cleanedName = cleanTaxonomyLabel(input.name);
    const normalizedName = normalizeTaxonomyLabel(cleanedName);
    const parentId = input.parentId ?? null;

    try {
      return await withTransaction(this.db, async (tx) => {
        await acquireUserTaxonomyLock(tx, validUserId);

        const [subject] = await tx
          .select()
          .from(subjects)
          .where(and(eq(subjects.id, input.subjectId), eq(subjects.userId, validUserId)))
          .limit(1);

        if (!subject) {
          throw new TaxonomyError(
            'NOT_FOUND',
            404,
            'Materia nao encontrada ou sem permissao de acesso.',
          );
        }

        if (subject.archivedAt !== null) {
          throw new TaxonomyError(
            'INACTIVE_TARGET',
            422,
            'Nao e possivel criar assuntos dentro de uma materia desativada.',
          );
        }

        let parentAncestors: Array<{ ancestorId: string; depth: number }> = [];

        if (parentId !== null) {
          const [parent] = await tx
            .select()
            .from(topicNodes)
            .where(and(eq(topicNodes.id, parentId), eq(topicNodes.userId, validUserId)))
            .limit(1);

          if (!parent) {
            throw new TaxonomyError(
              'NOT_FOUND',
              404,
              'Categoria pai nao encontrada ou sem permissao de acesso.',
            );
          }

          if (parent.subjectId !== input.subjectId) {
            throw new TaxonomyError(
              'VALIDATION_ERROR',
              422,
              'A categoria pai informada pertence a outra materia.',
            );
          }

          if (parent.archivedAt !== null) {
            throw new TaxonomyError(
              'INACTIVE_TARGET',
              422,
              'Nao e possivel criar subassunto dentro de uma categoria desativada.',
            );
          }

          parentAncestors = await tx
            .select({
              ancestorId: topicNodeClosure.ancestorId,
              depth: topicNodeClosure.depth,
            })
            .from(topicNodeClosure)
            .where(eq(topicNodeClosure.descendantId, parentId));

          const newDepth = parentAncestors.length + 1;
          if (newDepth > MAX_TAXONOMY_DEPTH) {
            throw new TaxonomyError(
              'MAX_DEPTH_EXCEEDED',
              422,
              `Profundidade maxima operacional de ${MAX_TAXONOMY_DEPTH} niveis excedida.`,
            );
          }
        }

        // Verifica duplicidade entre irmaos sob o mesmo pai
        const [duplicate] = await tx
          .select()
          .from(topicNodes)
          .where(
            and(
              eq(topicNodes.userId, validUserId),
              eq(topicNodes.subjectId, input.subjectId),
              parentId ? eq(topicNodes.parentId, parentId) : isNull(topicNodes.parentId),
              eq(topicNodes.normalizedName, normalizedName),
            ),
          )
          .limit(1);

        if (duplicate) {
          throw new TaxonomyError(
            'DUPLICATE_CATEGORY',
            409,
            `Ja existe uma categoria equivalente neste nivel: "${duplicate.name}".`,
            {
              existingNode: {
                kind: 'TOPIC',
                id: duplicate.id,
                subjectId: duplicate.subjectId,
                name: duplicate.name,
              },
            },
          );
        }

        const [maxOrderRow] = await tx
          .select({ maxOrder: sql<number>`coalesce(max(${topicNodes.sortOrder}), -1)::int` })
          .from(topicNodes)
          .where(
            and(
              eq(topicNodes.userId, validUserId),
              eq(topicNodes.subjectId, input.subjectId),
              parentId ? eq(topicNodes.parentId, parentId) : isNull(topicNodes.parentId),
            ),
          );

        const nextSortOrder = (Number(maxOrderRow?.maxOrder ?? -1) || -1) + 1;

        const [created] = await tx
          .insert(topicNodes)
          .values({
            userId: validUserId,
            subjectId: input.subjectId,
            parentId,
            name: cleanedName,
            normalizedName,
            description: input.description ?? null,
            sortOrder: nextSortOrder,
          })
          .returning();

        if (!created) {
          throw new Error('Falha ao criar assunto.');
        }

        const closureRows = [
          { ancestorId: created.id, descendantId: created.id, depth: 0 },
          ...parentAncestors.map((anc) => ({
            ancestorId: anc.ancestorId,
            descendantId: created.id,
            depth: anc.depth + 1,
          })),
        ];

        await tx.insert(topicNodeClosure).values(closureRows);

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'TOPIC_NODE',
            entityId: created.id,
            action: 'CREATE_TOPIC_NODE',
            afterJson: {
              name: created.name,
              subjectId: created.subjectId,
              parentId: created.parentId,
            },
          },
          tx,
        );

        return created;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new TaxonomyError(
          'DUPLICATE_CATEGORY',
          409,
          `Ja existe uma categoria equivalente a "${cleanedName}" neste nivel.`,
        );
      }
      throw error;
    }
  }

  async updateTopicNode(
    userId: string,
    nodeId: string,
    rawInput: unknown,
  ): Promise<TopicNodeRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validNodeId = assertValidUuid(nodeId, 'nodeId');
    const input = updateTopicNodeSchema.parse(rawInput);

    try {
      return await withTransaction(this.db, async (tx) => {
        await acquireUserTaxonomyLock(tx, validUserId);

        const [current] = await tx
          .select()
          .from(topicNodes)
          .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
          .limit(1);

        if (!current) {
          throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado ou sem permissao.');
        }

        const nextName = input.name !== undefined ? cleanTaxonomyLabel(input.name) : current.name;
        const nextNormalized = normalizeTaxonomyLabel(nextName);

        if (nextNormalized !== current.normalizedName) {
          const [duplicate] = await tx
            .select()
            .from(topicNodes)
            .where(
              and(
                eq(topicNodes.userId, validUserId),
                eq(topicNodes.subjectId, current.subjectId),
                current.parentId
                  ? eq(topicNodes.parentId, current.parentId)
                  : isNull(topicNodes.parentId),
                eq(topicNodes.normalizedName, nextNormalized),
                ne(topicNodes.id, validNodeId),
              ),
            )
            .limit(1);

          if (duplicate) {
            throw new TaxonomyError(
              'DUPLICATE_CATEGORY',
              409,
              `Ja existe uma categoria equivalente neste nivel: "${duplicate.name}".`,
              {
                existingNode: {
                  kind: 'TOPIC',
                  id: duplicate.id,
                  subjectId: duplicate.subjectId,
                  name: duplicate.name,
                },
              },
            );
          }
        }

        const nextArchivedAt =
          input.isActive === undefined
            ? current.archivedAt
            : input.isActive
              ? null
              : (current.archivedAt ?? new Date());

        const [updated] = await tx
          .update(topicNodes)
          .set({
            name: nextName,
            normalizedName: nextNormalized,
            description: input.description !== undefined ? input.description : current.description,
            archivedAt: nextArchivedAt,
            updatedAt: new Date(),
          })
          .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
          .returning();

        if (!updated) {
          throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado.');
        }

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'TOPIC_NODE',
            entityId: updated.id,
            action: 'UPDATE_TOPIC_NODE',
            beforeJson: {
              name: current.name,
              description: current.description,
              isActive: current.archivedAt === null,
            },
            afterJson: {
              name: updated.name,
              description: updated.description,
              isActive: updated.archivedAt === null,
            },
          },
          tx,
        );

        return updated;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new TaxonomyError(
          'DUPLICATE_CATEGORY',
          409,
          'Ja existe uma categoria equivalente neste nivel.',
        );
      }
      throw error;
    }
  }

  async moveTopicNode(userId: string, nodeId: string, rawInput: unknown): Promise<TopicNodeRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validNodeId = assertValidUuid(nodeId, 'nodeId');
    const { targetSubjectId, targetParentId } = moveTopicNodeSchema.parse(rawInput);

    try {
      return await withTransaction(this.db, async (tx) => {
        // Serializa movimentacoes concorrentes do mesmo usuario para garantir ausencia total de ciclos
        await acquireUserTaxonomyLock(tx, validUserId);

        const [node] = await tx
          .select()
          .from(topicNodes)
          .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
          .limit(1);

        if (!node) {
          throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado ou sem permissao.');
        }

        // Caso 1: no como pai de si mesmo
        if (targetParentId === validNodeId) {
          throw new TaxonomyError(
            'CYCLE_DETECTED',
            422,
            'Operacao invalida: uma categoria nao pode ser movida para dentro de si mesma.',
          );
        }

        const [targetSubject] = await tx
          .select()
          .from(subjects)
          .where(and(eq(subjects.id, targetSubjectId), eq(subjects.userId, validUserId)))
          .limit(1);

        if (!targetSubject) {
          throw new TaxonomyError(
            'NOT_FOUND',
            404,
            'Materia de destino nao encontrada ou sem permissao.',
          );
        }

        if (targetSubject.archivedAt !== null) {
          throw new TaxonomyError(
            'INACTIVE_TARGET',
            422,
            'Nao e possivel mover para uma materia desativada.',
          );
        }

        let targetAncestors: Array<{ ancestorId: string; depth: number }> = [];

        if (targetParentId !== null) {
          const [targetParent] = await tx
            .select()
            .from(topicNodes)
            .where(and(eq(topicNodes.id, targetParentId), eq(topicNodes.userId, validUserId)))
            .limit(1);

          if (!targetParent) {
            throw new TaxonomyError(
              'NOT_FOUND',
              404,
              'Categoria pai de destino nao encontrada ou sem permissao.',
            );
          }

          if (targetParent.subjectId !== targetSubjectId) {
            throw new TaxonomyError(
              'VALIDATION_ERROR',
              422,
              'A categoria pai de destino nao pertence a materia informada.',
            );
          }

          if (targetParent.archivedAt !== null) {
            throw new TaxonomyError(
              'INACTIVE_TARGET',
              422,
              'Nao e possivel mover para dentro de uma categoria desativada.',
            );
          }

          // Casos 2 e 3: descendente direto ou indireto como pai de seu proprio ancestral
          const [cycleLink] = await tx
            .select()
            .from(topicNodeClosure)
            .where(
              and(
                eq(topicNodeClosure.ancestorId, validNodeId),
                eq(topicNodeClosure.descendantId, targetParentId),
              ),
            )
            .limit(1);

          if (cycleLink) {
            throw new TaxonomyError(
              'CYCLE_DETECTED',
              422,
              'Operacao bloqueada: mover esta categoria para um de seus proprios descendentes criaria um ciclo na hierarquia.',
            );
          }

          targetAncestors = await tx
            .select({
              ancestorId: topicNodeClosure.ancestorId,
              depth: topicNodeClosure.depth,
            })
            .from(topicNodeClosure)
            .where(eq(topicNodeClosure.descendantId, targetParentId));
        }

        // Sem mudanca efetiva de localizacao
        if (node.subjectId === targetSubjectId && node.parentId === targetParentId) {
          return node;
        }

        // Verifica duplicidade no destino
        const [duplicateAtTarget] = await tx
          .select()
          .from(topicNodes)
          .where(
            and(
              eq(topicNodes.userId, validUserId),
              eq(topicNodes.subjectId, targetSubjectId),
              targetParentId
                ? eq(topicNodes.parentId, targetParentId)
                : isNull(topicNodes.parentId),
              eq(topicNodes.normalizedName, node.normalizedName),
              ne(topicNodes.id, validNodeId),
            ),
          )
          .limit(1);

        if (duplicateAtTarget) {
          throw new TaxonomyError(
            'DUPLICATE_CATEGORY',
            409,
            `Ja existe uma categoria equivalente no destino: "${duplicateAtTarget.name}".`,
            {
              existingNode: {
                kind: 'TOPIC',
                id: duplicateAtTarget.id,
                subjectId: duplicateAtTarget.subjectId,
                name: duplicateAtTarget.name,
              },
            },
          );
        }

        // Recupera toda a subarvore do no movido (inclui o proprio no com depth 0)
        const subtreeRows = await tx
          .select({
            descendantId: topicNodeClosure.descendantId,
            depth: topicNodeClosure.depth,
          })
          .from(topicNodeClosure)
          .where(eq(topicNodeClosure.ancestorId, validNodeId));

        const maxSubtreeHeight = subtreeRows.reduce((max, row) => Math.max(max, row.depth), 0);
        const resultingMaxDepth = targetAncestors.length + 1 + maxSubtreeHeight;

        if (resultingMaxDepth > MAX_TAXONOMY_DEPTH) {
          throw new TaxonomyError(
            'MAX_DEPTH_EXCEEDED',
            422,
            `A movimentacao excederia a profundidade maxima operacional de ${MAX_TAXONOMY_DEPTH} niveis.`,
          );
        }

        const subtreeIds = subtreeRows.map((row) => row.descendantId);

        // Calcula novo sortOrder no destino
        const [maxOrderRow] = await tx
          .select({ maxOrder: sql<number>`coalesce(max(${topicNodes.sortOrder}), -1)::int` })
          .from(topicNodes)
          .where(
            and(
              eq(topicNodes.userId, validUserId),
              eq(topicNodes.subjectId, targetSubjectId),
              targetParentId
                ? eq(topicNodes.parentId, targetParentId)
                : isNull(topicNodes.parentId),
            ),
          );
        const nextSortOrder = (Number(maxOrderRow?.maxOrder ?? -1) || -1) + 1;

        // 1. Atualiza o no movido (preserva o mesmo UUID!)
        const [moved] = await tx
          .update(topicNodes)
          .set({
            subjectId: targetSubjectId,
            parentId: targetParentId,
            sortOrder: nextSortOrder,
            updatedAt: new Date(),
          })
          .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
          .returning();

        if (!moved) {
          throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado.');
        }

        // 2. Se mudou de materia, atualiza subjectId em toda a subarvore e nas classificacoes existentes
        //    preservando rigorosamente os mesmos IDs de topic_nodes e question_classifications!
        if (node.subjectId !== targetSubjectId && subtreeIds.length > 0) {
          await tx
            .update(topicNodes)
            .set({ subjectId: targetSubjectId, updatedAt: new Date() })
            .where(and(eq(topicNodes.userId, validUserId), inArray(topicNodes.id, subtreeIds)));

          await tx
            .update(questionClassifications)
            .set({ subjectId: targetSubjectId })
            .where(
              and(
                eq(questionClassifications.userId, validUserId),
                inArray(questionClassifications.topicNodeId, subtreeIds),
              ),
            );
        }

        // 3. Remove ancestrais antigos externos da closure table para toda a subarvore
        const oldExternalAncestors = await tx
          .select({ ancestorId: topicNodeClosure.ancestorId })
          .from(topicNodeClosure)
          .where(
            and(eq(topicNodeClosure.descendantId, validNodeId), sql`${topicNodeClosure.depth} > 0`),
          );

        const oldExternalIds = oldExternalAncestors.map((row) => row.ancestorId);
        if (oldExternalIds.length > 0 && subtreeIds.length > 0) {
          await tx
            .delete(topicNodeClosure)
            .where(
              and(
                inArray(topicNodeClosure.ancestorId, oldExternalIds),
                inArray(topicNodeClosure.descendantId, subtreeIds),
              ),
            );
        }

        // 4. Insere novos pares cartesianos (ancestrais do destino x subarvore movida)
        if (targetAncestors.length > 0 && subtreeRows.length > 0) {
          const newClosureRows = targetAncestors.flatMap((anc) =>
            subtreeRows.map((sub) => ({
              ancestorId: anc.ancestorId,
              descendantId: sub.descendantId,
              depth: anc.depth + 1 + sub.depth,
            })),
          );
          await tx.insert(topicNodeClosure).values(newClosureRows);
        }

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'TOPIC_NODE',
            entityId: moved.id,
            action: 'MOVE_TOPIC_NODE',
            beforeJson: { subjectId: node.subjectId, parentId: node.parentId },
            afterJson: { subjectId: moved.subjectId, parentId: moved.parentId },
          },
          tx,
        );

        return moved;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new TaxonomyError(
          'DUPLICATE_CATEGORY',
          409,
          'Ja existe uma categoria equivalente no destino selecionado.',
        );
      }
      throw error;
    }
  }

  async reorderTopicNodes(userId: string, rawInput: unknown): Promise<{ updatedCount: number }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const { subjectId, parentId, orderedIds } = reorderTopicNodesSchema.parse(rawInput);

    return withTransaction(this.db, async (tx) => {
      await acquireUserTaxonomyLock(tx, validUserId);

      const siblings = await tx
        .select({ id: topicNodes.id })
        .from(topicNodes)
        .where(
          and(
            eq(topicNodes.userId, validUserId),
            eq(topicNodes.subjectId, subjectId),
            parentId ? eq(topicNodes.parentId, parentId) : isNull(topicNodes.parentId),
            inArray(topicNodes.id, orderedIds),
          ),
        );

      if (siblings.length !== new Set(orderedIds).size) {
        throw new TaxonomyError(
          'VALIDATION_ERROR',
          422,
          'Todos os itens reordenados devem pertencer ao mesmo pai e ao usuario autenticado.',
        );
      }

      for (let index = 0; index < orderedIds.length; index += 1) {
        const id = orderedIds[index]!;
        await tx
          .update(topicNodes)
          .set({ sortOrder: index, updatedAt: new Date() })
          .where(and(eq(topicNodes.id, id), eq(topicNodes.userId, validUserId)));
      }

      return { updatedCount: orderedIds.length };
    });
  }

  async deleteTopicNode(userId: string, nodeId: string): Promise<{ deletedId: string }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validNodeId = assertValidUuid(nodeId, 'nodeId');

    return withTransaction(this.db, async (tx) => {
      await acquireUserTaxonomyLock(tx, validUserId);

      const [existing] = await tx
        .select()
        .from(topicNodes)
        .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)))
        .limit(1);

      if (!existing) {
        throw new TaxonomyError('NOT_FOUND', 404, 'Assunto nao encontrado ou sem permissao.');
      }

      const [childrenRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(topicNodes)
        .where(and(eq(topicNodes.userId, validUserId), eq(topicNodes.parentId, validNodeId)));

      const [questionsRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(questionClassifications)
        .where(
          and(
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.topicNodeId, validNodeId),
          ),
        );

      const childrenCount = Number(childrenRow?.count ?? 0);
      const questionCount = Number(questionsRow?.count ?? 0);

      if (childrenCount > 0 || questionCount > 0) {
        throw new TaxonomyError(
          'DEPENDENCY_EXISTS',
          409,
          'Nao e possivel excluir esta categoria porque existem subassuntos ou questoes vinculadas. Desative-a para preservar o historico.',
          {
            dependencies: { childrenCount, questionCount },
          },
        );
      }

      await tx
        .delete(topicNodes)
        .where(and(eq(topicNodes.id, validNodeId), eq(topicNodes.userId, validUserId)));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'TOPIC_NODE',
          entityId: existing.id,
          action: 'DELETE_TOPIC_NODE',
          beforeJson: {
            name: existing.name,
            subjectId: existing.subjectId,
            parentId: existing.parentId,
          },
        },
        tx,
      );

      return { deletedId: existing.id };
    });
  }

  async searchTaxonomy(userId: string, rawInput: unknown): Promise<TaxonomySearchResultItem[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const { q, includeInactive, limit } = searchTaxonomyQuerySchema.parse(rawInput);
    const normalizedQuery = normalizeTaxonomyLabel(q);
    if (!normalizedQuery) {
      return [];
    }

    const pattern = `%${normalizedQuery}%`;

    const matchedSubjects = await this.db
      .select()
      .from(subjects)
      .where(
        and(
          eq(subjects.userId, validUserId),
          sql`${subjects.normalizedName} LIKE ${pattern}`,
          includeInactive ? undefined : isNull(subjects.archivedAt),
        ),
      )
      .orderBy(asc(subjects.sortOrder), asc(subjects.name))
      .limit(limit);

    const matchedTopics = await this.db
      .select()
      .from(topicNodes)
      .where(
        and(
          eq(topicNodes.userId, validUserId),
          sql`${topicNodes.normalizedName} LIKE ${pattern}`,
          includeInactive ? undefined : isNull(topicNodes.archivedAt),
        ),
      )
      .orderBy(asc(topicNodes.sortOrder), asc(topicNodes.name))
      .limit(limit);

    const subjectIdsNeeded = new Set<string>();
    for (const s of matchedSubjects) subjectIdsNeeded.add(s.id);
    for (const t of matchedTopics) subjectIdsNeeded.add(t.subjectId);

    const subjectNameMap = new Map<string, string>();
    if (subjectIdsNeeded.size > 0) {
      const subjectRows = await this.db
        .select({ id: subjects.id, name: subjects.name })
        .from(subjects)
        .where(
          and(eq(subjects.userId, validUserId), inArray(subjects.id, Array.from(subjectIdsNeeded))),
        );
      for (const row of subjectRows) {
        subjectNameMap.set(row.id, row.name);
      }
    }

    // Carrega todos os ancestrais dos topicos encontrados em uma unica query via closure table
    const matchedTopicIds = matchedTopics.map((t) => t.id);
    const ancestorsByTopic = new Map<string, Array<{ id: string; name: string; depth: number }>>();

    if (matchedTopicIds.length > 0) {
      const closureRows = await this.db
        .select({
          descendantId: topicNodeClosure.descendantId,
          ancestorId: topicNodes.id,
          ancestorName: topicNodes.name,
          depthFromNode: topicNodeClosure.depth,
        })
        .from(topicNodeClosure)
        .innerJoin(topicNodes, eq(topicNodes.id, topicNodeClosure.ancestorId))
        .where(
          and(
            inArray(topicNodeClosure.descendantId, matchedTopicIds),
            eq(topicNodes.userId, validUserId),
          ),
        )
        .orderBy(sql`${topicNodeClosure.depth} DESC`);

      for (const row of closureRows) {
        const list = ancestorsByTopic.get(row.descendantId) ?? [];
        list.push({
          id: row.ancestorId,
          name: row.ancestorName,
          depth: row.depthFromNode,
        });
        ancestorsByTopic.set(row.descendantId, list);
      }
    }

    // Contagem de questoes por no e materia
    const questionCountRows = await this.db
      .select({
        subjectId: questionClassifications.subjectId,
        topicNodeId: questionClassifications.topicNodeId,
        count: sql<number>`count(distinct ${questionClassifications.examQuestionId})::int`,
      })
      .from(questionClassifications)
      .where(eq(questionClassifications.userId, validUserId))
      .groupBy(questionClassifications.subjectId, questionClassifications.topicNodeId);

    const subjectTotals = new Map<string, number>();
    const topicDirectTotals = new Map<string, number>();
    for (const row of questionCountRows) {
      const cnt = Number(row.count) || 0;
      subjectTotals.set(row.subjectId, (subjectTotals.get(row.subjectId) ?? 0) + cnt);
      if (row.topicNodeId) {
        topicDirectTotals.set(row.topicNodeId, cnt);
      }
    }

    const results: TaxonomySearchResultItem[] = [];

    for (const subject of matchedSubjects) {
      const breadcrumb: TaxonomyBreadcrumbItem[] = [
        { kind: 'SUBJECT', id: subject.id, name: subject.name },
      ];
      results.push({
        kind: 'SUBJECT',
        id: subject.id,
        subjectId: subject.id,
        name: subject.name,
        description: subject.description,
        isActive: subject.archivedAt === null,
        depth: 0,
        fullPath: subject.name,
        breadcrumb,
        questionCount: subjectTotals.get(subject.id) ?? 0,
      });
    }

    for (const topic of matchedTopics) {
      const subjectName = subjectNameMap.get(topic.subjectId) ?? 'Materia';
      const ancestorChain = ancestorsByTopic.get(topic.id) ?? [
        { id: topic.id, name: topic.name, depth: 0 },
      ];
      const breadcrumb: TaxonomyBreadcrumbItem[] = [
        { kind: 'SUBJECT', id: topic.subjectId, name: subjectName },
        ...ancestorChain.map((anc) => ({
          kind: 'TOPIC' as const,
          id: anc.id,
          name: anc.name,
        })),
      ];

      results.push({
        kind: 'TOPIC',
        id: topic.id,
        subjectId: topic.subjectId,
        name: topic.name,
        description: topic.description,
        isActive: topic.archivedAt === null,
        depth: ancestorChain.length,
        fullPath: breadcrumb.map((b) => b.name).join(' > '),
        breadcrumb,
        questionCount: topicDirectTotals.get(topic.id) ?? 0,
      });
    }

    return results.slice(0, limit);
  }
}
