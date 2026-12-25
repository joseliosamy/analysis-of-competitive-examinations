import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildGlobalCacheKey,
  CACHE_TAGS,
  cachedQuery,
  invalidateTaxonomyCache,
} from '@/lib/cache/tags';
import { normalizeTaxonomyLabel } from '@/modules/taxonomy/normalize';
import { AuditRepository } from '@/server/audit/repository';
import type { AppDatabase } from '@/server/db';
import { runAfterResponse } from '@/server/runtime/after';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  processingJobs,
  taxonomySuggestions,
} from '@/server/db/schema';
import {
  loadCanonicalTaxonomyCatalog,
  type CanonicalCatalogNode,
} from '@/server/db/seeds/canonical-taxonomy';

export const suggestionStatusSchema = z.enum(['PENDING', 'APPROVED', 'MERGED', 'REJECTED']);
export type SuggestionStatus = z.infer<typeof suggestionStatusSchema>;

export const listSuggestionsQuerySchema = z.object({
  status: suggestionStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const mergeSuggestionSchema = z.object({
  targetCanonicalNodeId: z.string().uuid('Selecione um nó canônico válido.'),
});

export const rejectSuggestionSchema = z.object({
  reason: z.string().trim().max(400).optional(),
});

export interface AdminSuggestionItemDto {
  id: string;
  jobId: string;
  questionNumber: number;
  suggestedSubject: string;
  suggestedPath: string[];
  confidence: string;
  status: SuggestionStatus;
  targetCanonicalNodeId: string | null;
  rejectionReason: string | null;
  affectedQuestionsCount: number;
  sampleStatement: string | null;
  createdAt: string;
}

export interface AdminSuggestionsListResultDto {
  items: AdminSuggestionItemDto[];
  totalCount: number;
  pendingCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  canonicalCatalog: CanonicalCatalogNode[];
}

export class AdminTaxonomySuggestionsService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async list(rawQuery: {
    status?: string;
    page?: string | number;
    pageSize?: string | number;
  }): Promise<AdminSuggestionsListResultDto> {
    const query = listSuggestionsQuerySchema.parse(rawQuery);
    const whereClause = query.status ? eq(taxonomySuggestions.status, query.status) : undefined;

    const [countRows, pendingRows, rows, canonicalCatalog] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(taxonomySuggestions)
        .where(whereClause),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(taxonomySuggestions)
        .where(eq(taxonomySuggestions.status, 'PENDING')),
      this.db
        .select({
          id: taxonomySuggestions.id,
          jobId: taxonomySuggestions.jobId,
          questionNumber: taxonomySuggestions.questionNumber,
          suggestedSubject: taxonomySuggestions.suggestedSubject,
          suggestedPathJson: taxonomySuggestions.suggestedPathJson,
          confidence: taxonomySuggestions.confidence,
          status: taxonomySuggestions.status,
          targetCanonicalNodeId: taxonomySuggestions.targetCanonicalNodeId,
          rejectionReason: taxonomySuggestions.rejectionReason,
          createdAt: taxonomySuggestions.createdAt,
          sampleStatement: sql<string | null>`(
            SELECT left(elem->>'s', 260)
            FROM jsonb_array_elements(coalesce(${processingJobs.draftPayloadJson}->'questions', '[]'::jsonb)) AS elem
            WHERE (elem->>'n') ~ '^[0-9]+$' AND (elem->>'n')::int = ${taxonomySuggestions.questionNumber}
            LIMIT 1
          )`,
        })
        .from(taxonomySuggestions)
        .leftJoin(processingJobs, eq(processingJobs.id, taxonomySuggestions.jobId))
        .where(whereClause)
        .orderBy(desc(taxonomySuggestions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      cachedQuery(
        () => loadCanonicalTaxonomyCatalog(this.db),
        buildGlobalCacheKey('canonical-taxonomy'),
        {
          tags: [CACHE_TAGS.canonicalTaxonomy()],
          revalidate: 3600,
        },
      ),
    ]);

    const totalCount = Number(countRows[0]?.total ?? 0);
    const pendingCount = Number(pendingRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / query.pageSize));

    const items: AdminSuggestionItemDto[] = rows.map((r) => ({
      id: r.id,
      jobId: r.jobId,
      questionNumber: r.questionNumber,
      suggestedSubject: r.suggestedSubject,
      suggestedPath: Array.isArray(r.suggestedPathJson) ? r.suggestedPathJson : [],
      confidence: r.confidence,
      status: r.status as SuggestionStatus,
      targetCanonicalNodeId: r.targetCanonicalNodeId ?? null,
      rejectionReason: r.rejectionReason ?? null,
      affectedQuestionsCount: 1,
      sampleStatement: r.sampleStatement ?? null,
      createdAt: r.createdAt.toISOString(),
    }));

    return {
      items,
      totalCount,
      pendingCount,
      page: Math.min(query.page, totalPages),
      pageSize: query.pageSize,
      totalPages,
      canonicalCatalog,
    };
  }

  /**
   * Aprova sugestao criando materia/nos canonicos de forma idempotente via normalized_name.
   */
  async approve(adminUserId: string, suggestionId: string) {
    const [existing] = await this.db
      .select()
      .from(taxonomySuggestions)
      .where(eq(taxonomySuggestions.id, suggestionId))
      .limit(1);

    if (!existing) {
      throw new Error('Sugestão de taxonomia não encontrada.');
    }

    const normSubject = normalizeTaxonomyLabel(existing.suggestedSubject);
    let [subjectRow] = await this.db
      .select()
      .from(canonicalSubjects)
      .where(eq(canonicalSubjects.normalizedName, normSubject))
      .limit(1);

    if (!subjectRow) {
      const [insertedSubject] = await this.db
        .insert(canonicalSubjects)
        .values({
          name: existing.suggestedSubject.trim(),
          normalizedName: normSubject,
        })
        .onConflictDoNothing()
        .returning();
      subjectRow = insertedSubject;
      if (!subjectRow) {
        [subjectRow] = await this.db
          .select()
          .from(canonicalSubjects)
          .where(eq(canonicalSubjects.normalizedName, normSubject))
          .limit(1);
      }
    }

    let lastNodeId: string | null = null;
    if (subjectRow) {
      const pathSegments = Array.isArray(existing.suggestedPathJson)
        ? existing.suggestedPathJson
        : [];
      for (const rawSegment of pathSegments) {
        const cleanName = rawSegment.trim();
        if (!cleanName) continue;
        const normName = normalizeTaxonomyLabel(cleanName);

        const existingNodes = await this.db
          .select()
          .from(canonicalTopicNodes)
          .where(
            and(
              eq(canonicalTopicNodes.subjectId, subjectRow.id),
              eq(canonicalTopicNodes.normalizedName, normName),
            ),
          );
        const match = existingNodes.find((n) => (n.parentId ?? null) === (lastNodeId ?? null));
        if (match) {
          lastNodeId = match.id;
          continue;
        }

        const insertedRows: Array<typeof canonicalTopicNodes.$inferSelect> = await this.db
          .insert(canonicalTopicNodes)
          .values({
            subjectId: subjectRow.id,
            parentId: lastNodeId,
            name: cleanName,
            normalizedName: normName,
          })
          .onConflictDoNothing()
          .returning();

        const insertedNode = insertedRows[0];
        if (insertedNode) {
          lastNodeId = insertedNode.id;
        }
      }
    }

    const [updated] = await this.db
      .update(taxonomySuggestions)
      .set({
        status: 'APPROVED',
        targetCanonicalNodeId: lastNodeId,
        reviewedBy: adminUserId,
      })
      .where(eq(taxonomySuggestions.id, suggestionId))
      .returning();

    invalidateTaxonomyCache();

    await runAfterResponse(async () => {
      await this.auditRepo.record(adminUserId, {
        entityType: 'TOPIC_NODE',
        entityId: lastNodeId ?? subjectRow?.id ?? suggestionId,
        action: 'TAXONOMY_SUGGESTION_APPROVED',
        beforeJson: { status: existing.status, suggestedSubject: existing.suggestedSubject },
        afterJson: {
          status: 'APPROVED',
          suggestionId,
          canonicalSubjectId: subjectRow?.id ?? null,
          canonicalNodeId: lastNodeId,
        },
      });
    });

    return { suggestion: updated!, canonicalNodeId: lastNodeId };
  }

  async merge(adminUserId: string, suggestionId: string, targetCanonicalNodeId: string) {
    const [existing] = await this.db
      .select()
      .from(taxonomySuggestions)
      .where(eq(taxonomySuggestions.id, suggestionId))
      .limit(1);

    if (!existing) {
      throw new Error('Sugestão de taxonomia não encontrada.');
    }

    const [targetNode] = await this.db
      .select()
      .from(canonicalTopicNodes)
      .where(eq(canonicalTopicNodes.id, targetCanonicalNodeId))
      .limit(1);

    if (!targetNode) {
      throw new Error('Nó canônico de destino não encontrado.');
    }

    const [updated] = await this.db
      .update(taxonomySuggestions)
      .set({
        status: 'MERGED',
        targetCanonicalNodeId,
        reviewedBy: adminUserId,
      })
      .where(eq(taxonomySuggestions.id, suggestionId))
      .returning();

    invalidateTaxonomyCache();

    await runAfterResponse(async () => {
      await this.auditRepo.record(adminUserId, {
        entityType: 'TOPIC_NODE',
        entityId: targetCanonicalNodeId,
        action: 'TAXONOMY_SUGGESTION_MERGED',
        beforeJson: { status: existing.status, suggestedPath: existing.suggestedPathJson },
        afterJson: {
          status: 'MERGED',
          suggestionId,
          targetCanonicalNodeId,
        },
      });
    });

    return { suggestion: updated! };
  }

  async reject(adminUserId: string, suggestionId: string, reason?: string) {
    const [existing] = await this.db
      .select()
      .from(taxonomySuggestions)
      .where(eq(taxonomySuggestions.id, suggestionId))
      .limit(1);

    if (!existing) {
      throw new Error('Sugestão de taxonomia não encontrada.');
    }

    const [updated] = await this.db
      .update(taxonomySuggestions)
      .set({
        status: 'REJECTED',
        rejectionReason: reason?.trim() || null,
        reviewedBy: adminUserId,
      })
      .where(eq(taxonomySuggestions.id, suggestionId))
      .returning();

    invalidateTaxonomyCache();

    await runAfterResponse(async () => {
      await this.auditRepo.record(adminUserId, {
        entityType: 'TOPIC_NODE',
        entityId: suggestionId,
        action: 'TAXONOMY_SUGGESTION_REJECTED',
        beforeJson: { status: existing.status },
        afterJson: { status: 'REJECTED', suggestionId, reason: reason?.trim() || null },
        reason: reason?.trim() || null,
      });
    });

    return { suggestion: updated! };
  }
}
