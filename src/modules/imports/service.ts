import 'server-only';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  examQuestions,
  exams,
  importBatches,
  importItems,
  questionClassifications,
  subjects,
  topicNodeClosure,
  topicNodes,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import {
  cleanTaxonomyLabel,
  MAX_TAXONOMY_DEPTH,
  normalizeTaxonomyLabel,
} from '@/modules/taxonomy/normalize';
import { TaxonomyService } from '@/modules/taxonomy/service';
import {
  type CategoryResolutionItem,
  type CommitImportRequest,
  commitImportRequestSchema,
  type ExamImportPayload,
  IMPORT_SCHEMA_VERSION,
  type ImportValidationIssue,
} from './contract';
import { ImportError } from './errors';
import {
  type QuestionPreviewItem,
  runImportValidationPipeline,
  type UnknownCategoryGroup,
} from './validator';

export interface DuplicateImportNotice {
  type: 'EXACT_HASH' | 'PROBABLE_EXAM';
  existingBatchId: string | null;
  existingExamId: string | null;
  existingExamName: string;
  importedAt: string;
  message: string;
}

export interface ImportPreviewResult {
  previewBatchId: string | null;
  schemaVersion: string;
  promptVersion: string | null;
  inputMethod: 'FILE_UPLOAD' | 'DIRECT_PASTE';
  fileName: string | null;
  sourceHash: string;
  canCommitDirectly: boolean;
  blockingErrorCount: number;
  warningCount: number;
  infoCount: number;
  duplicateNotice: DuplicateImportNotice | null;
  examPreview: {
    title: string;
    contest: string | null;
    institution: string | null;
    board: string | null;
    year: number | null;
    takenAt: string;
    originType: string;
    evaluationMode: string;
    expectedQuestionCount: number | null;
    description: string | null;
    scoringRule: {
      pointsPerCorrect: number;
      pointsPerWrong: number;
      pointsPerBlank: number;
      voidPolicy: string;
      allowNegativeScore: boolean;
    };
  } | null;
  summary: {
    totalQuestions: number;
    validQuestions: number;
    warningQuestions: number;
    errorQuestions: number;
    missingOfficialAnswerCount: number;
    voidQuestionsCount: number;
    unclassifiedCount: number;
    unknownCategoryQuestionsCount: number;
  };
  issues: ImportValidationIssue[];
  unknownCategories: UnknownCategoryGroup[];
  questions: QuestionPreviewItem[];
}

export interface ImportCommitResult {
  batchId: string;
  examId: string;
  examName: string;
  importedQuestionsCount: number;
  classifiedQuestionsCount: number;
  unclassifiedQuestionsCount: number;
  createdCategoriesCount: number;
  warningCount: number;
  committedAt: string;
}

export interface ImportHistoryItem {
  id: string;
  examId: string | null;
  examName: string | null;
  schemaVersion: string;
  promptVersion: string | null;
  inputMethod: string;
  fileName: string | null;
  status: string;
  questionCount: number;
  errorCount: number;
  warningCount: number;
  createdAt: string;
  committedAt: string | null;
}

export interface ImportBatchDetailDto extends ImportHistoryItem {
  sourceHash: string;
  summary: Record<string, unknown> | null;
  errorLog: unknown;
  items: Array<{
    id: string;
    questionNumber: number;
    validationStatus: string;
    rawSubjectName: string | null;
    rawTopicPath: string[] | null;
    resolvedSubjectId: string | null;
    resolvedTopicNodeId: string | null;
    resolutionAction: string;
    examQuestionId: string | null;
    validationMessages: unknown;
  }>;
}

function deriveTakenAtDate(exam: ExamImportPayload['exam']): string {
  if (exam.taken_at) return exam.taken_at;
  if (exam.year) return `${exam.year}-01-01`;
  return new Date().toISOString().slice(0, 10);
}

function toNumericString(val: number): string {
  return val.toFixed(4);
}

function buildExamDescription(payload: ExamImportPayload): string | null {
  const parts: string[] = [];
  if (payload.exam.description) parts.push(payload.exam.description);
  if (payload.exam.institution) parts.push(`Órgão: ${payload.exam.institution}`);
  if (payload.source?.exam_code) parts.push(`Código de origem: ${payload.source.exam_code}`);
  if (payload.source?.source_reference)
    parts.push(`Referência: ${payload.source.source_reference}`);
  return parts.length > 0 ? parts.join(' | ') : null;
}

export class ImportService {
  private readonly auditRepo: AuditRepository;
  private readonly taxonomyService: TaxonomyService;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
    this.taxonomyService = new TaxonomyService(db);
  }

  private async detectDuplicateNotice(
    userId: string,
    sourceHash: string,
    payload: ExamImportPayload,
  ): Promise<DuplicateImportNotice | null> {
    const [existingBatch] = await this.db
      .select({
        id: importBatches.id,
        examId: importBatches.examId,
        committedAt: importBatches.committedAt,
        createdAt: importBatches.createdAt,
        summaryJson: importBatches.summaryJson,
      })
      .from(importBatches)
      .where(
        and(
          eq(importBatches.userId, userId),
          eq(importBatches.sourceHash, sourceHash),
          eq(importBatches.status, 'COMMITTED'),
        ),
      )
      .orderBy(desc(importBatches.committedAt))
      .limit(1);

    if (existingBatch) {
      const summaryObj = (existingBatch.summaryJson ?? {}) as Record<string, unknown>;
      const examName =
        typeof summaryObj.examName === 'string' ? summaryObj.examName : payload.exam.title;
      const dateStr = (existingBatch.committedAt ?? existingBatch.createdAt).toISOString();
      return {
        type: 'EXACT_HASH',
        existingBatchId: existingBatch.id,
        existingExamId: existingBatch.examId,
        existingExamName: examName,
        importedAt: dateStr,
        message: `Este conteúdo JSON (mesmo hash SHA-256) já foi importado anteriormente na prova "${examName}". Confirme explicitamente apenas se desejar criar uma nova cópia separada.`,
      };
    }

    const takenAt = deriveTakenAtDate(payload.exam);
    const normalizedTitle = normalizeTaxonomyLabel(payload.exam.title);
    const userExams = await this.db
      .select({
        id: exams.id,
        name: exams.name,
        board: exams.board,
        takenAt: exams.takenAt,
        createdAt: exams.createdAt,
      })
      .from(exams)
      .where(eq(exams.userId, userId))
      .orderBy(desc(exams.createdAt))
      .limit(100);

    const probableMatch = userExams.find((existing) => {
      const sameTitle = normalizeTaxonomyLabel(existing.name) === normalizedTitle;
      const sameDate = existing.takenAt === takenAt;
      const sameBoard =
        Boolean(payload.exam.board && existing.board) &&
        normalizeTaxonomyLabel(existing.board ?? '') ===
          normalizeTaxonomyLabel(payload.exam.board ?? '');
      return sameTitle && (sameDate || sameBoard);
    });

    if (probableMatch) {
      return {
        type: 'PROBABLE_EXAM',
        existingBatchId: null,
        existingExamId: probableMatch.id,
        existingExamName: probableMatch.name,
        importedAt: probableMatch.createdAt.toISOString(),
        message: `Já existe uma prova semelhante cadastrada ("${probableMatch.name}", data ${probableMatch.takenAt}). Verifique para evitar duplicidade acidental.`,
      };
    }

    return null;
  }

  async previewImport(
    userId: string,
    input: {
      rawJsonText: string;
      inputMethod: 'FILE_UPLOAD' | 'DIRECT_PASTE';
      fileName?: string | null;
    },
  ): Promise<ImportPreviewResult> {
    const validUserId = assertValidUuid(userId, 'userId');
    const safeFileName = input.fileName
      ? input.fileName.replace(/[/\\]/g, '_').slice(0, 180)
      : null;

    // Carrega taxonomia real do Marco 5 em lote (sem N+1)
    const taxonomyTree = await this.taxonomyService.getTaxonomyTree(validUserId, {
      includeInactive: false,
    });

    const validation = runImportValidationPipeline(input.rawJsonText, taxonomyTree);

    if (!validation.parsedPayload) {
      return {
        previewBatchId: null,
        schemaVersion: validation.detectedSchemaVersion ?? IMPORT_SCHEMA_VERSION,
        promptVersion: null,
        inputMethod: input.inputMethod,
        fileName: safeFileName,
        sourceHash: validation.sourceHash,
        canCommitDirectly: false,
        blockingErrorCount: validation.blockingErrorCount,
        warningCount: validation.warningCount,
        infoCount: validation.infoCount,
        duplicateNotice: null,
        examPreview: null,
        summary: validation.summary,
        issues: validation.issues,
        unknownCategories: [],
        questions: [],
      };
    }

    const payload = validation.parsedPayload;
    const duplicateNotice = await this.detectDuplicateNotice(
      validUserId,
      validation.sourceHash,
      payload,
    );

    const allIssues = [...validation.issues];
    if (duplicateNotice) {
      allIssues.unshift({
        code:
          duplicateNotice.type === 'EXACT_HASH'
            ? 'DUPLICATE_SOURCE_HASH'
            : 'PROBABLE_DUPLICATE_EXAM',
        layer: 6,
        severity: 'WARNING',
        questionNumber: null,
        fieldPath: 'exam',
        message: duplicateNotice.message,
        resolutionHint:
          'Revise o histórico de importações antes de confirmar para evitar provas duplicadas.',
      });
    }

    const warningCount = allIssues.filter((i) => i.severity === 'WARNING').length;
    const infoCount = allIssues.filter((i) => i.severity === 'INFO').length;

    const takenAt = deriveTakenAtDate(payload.exam);
    const scoring = payload.exam.scoring_rule ?? {
      points_per_correct: 1,
      points_per_wrong: 0,
      points_per_blank: 0,
      void_policy: 'EXCLUDE_FROM_TOTAL' as const,
      allow_negative_score: true,
    };

    const summaryPayload = {
      examName: payload.exam.title,
      errorCount: validation.blockingErrorCount,
      warningCount,
      infoCount,
      duplicateType: duplicateNotice?.type ?? null,
      ...validation.summary,
    };

    // Persiste lote PREVIEWED + import_items para rastreabilidade e idempotencia
    const batchId = await withTransaction(this.db, async (tx) => {
      const [batch] = await tx
        .insert(importBatches)
        .values({
          userId: validUserId,
          schemaVersion: validation.detectedSchemaVersion ?? payload.schema_version,
          promptVersion: payload.prompt_version ?? null,
          inputMethod: input.inputMethod,
          fileName: safeFileName,
          sourceHash: validation.sourceHash,
          importMode: 'CREATE_EXAM',
          status: 'PREVIEWED',
          rawPayload: payload,
          summaryJson: summaryPayload,
          errorLog: allIssues.length > 0 ? allIssues : null,
          questionCount: payload.questions.length,
        })
        .returning({ id: importBatches.id });

      if (!batch) {
        throw new ImportError(
          'INTERNAL_ERROR',
          500,
          'Falha ao registrar lote de pré-visualização.',
        );
      }

      if (validation.questionPreviews.length > 0) {
        await tx.insert(importItems).values(
          validation.questionPreviews.map((q) => ({
            batchId: batch.id,
            questionNumber: q.questionNumber,
            validationStatus: q.validationStatus,
            validationMessages: q.issues.length > 0 ? q.issues : null,
            rawSubjectName: q.category.rawSubject,
            rawTopicPath: q.category.rawTopicPath.length > 0 ? q.category.rawTopicPath : null,
            resolvedSubjectId: q.category.resolvedSubjectId,
            resolvedTopicNodeId: q.category.resolvedTopicNodeId,
            resolutionAction: q.category.status === 'MATCHED' ? 'MATCHED' : 'UNCLASSIFIED',
          })),
        );
      }

      return batch.id;
    });

    const canCommitDirectly =
      validation.blockingErrorCount === 0 &&
      validation.unknownCategories.length === 0 &&
      duplicateNotice?.type !== 'EXACT_HASH';

    return {
      previewBatchId: batchId,
      schemaVersion: validation.detectedSchemaVersion ?? payload.schema_version,
      promptVersion: payload.prompt_version ?? null,
      inputMethod: input.inputMethod,
      fileName: safeFileName,
      sourceHash: validation.sourceHash,
      canCommitDirectly,
      blockingErrorCount: validation.blockingErrorCount,
      warningCount,
      infoCount,
      duplicateNotice,
      examPreview: {
        title: payload.exam.title,
        contest: payload.exam.contest ?? null,
        institution: payload.exam.institution ?? null,
        board: payload.exam.board ?? null,
        year: payload.exam.year ?? null,
        takenAt,
        originType: payload.exam.origin_type,
        evaluationMode: payload.exam.evaluation_mode,
        expectedQuestionCount: payload.exam.expected_question_count ?? null,
        description: payload.exam.description ?? null,
        scoringRule: {
          pointsPerCorrect: scoring.points_per_correct,
          pointsPerWrong: scoring.points_per_wrong,
          pointsPerBlank: scoring.points_per_blank,
          voidPolicy: scoring.void_policy,
          allowNegativeScore: scoring.allow_negative_score,
        },
      },
      summary: validation.summary,
      issues: allIssues,
      unknownCategories: validation.unknownCategories,
      questions: validation.questionPreviews,
    };
  }

  /**
   * Cria explicitamente um ramo de taxonomia dentro da transacao de importacao,
   * respeitando rigorosamente as mesmas regras de normalizacao, profundidade e closure do Marco 5.
   */
  /**
   * Cache em memoria dentro de uma transacao de commit para eliminar N+1 em caminhos compartilhados.
   */
  private async ensureCategoryPathInTx(
    tx: AppDatabase,
    userId: string,
    rawSubjectName: string,
    rawTopicPath: string[],
    cache?: {
      subjectByNorm: Map<string, { id: string; archivedAt: Date | null }>;
      nodeByKey: Map<string, { id: string; archivedAt: Date | null }>;
      ancestorsByNodeId: Map<string, Array<{ ancestorId: string; depth: number }>>;
      nextSubjectSortOrder: { value: number | null };
      nextNodeSortByParent: Map<string, number>;
    },
  ): Promise<{ subjectId: string; topicNodeId: string | null; createdCount: number }> {
    let createdCount = 0;
    const cleanedSubject = cleanTaxonomyLabel(rawSubjectName);
    const normalizedSubject = normalizeTaxonomyLabel(cleanedSubject);

    if (rawTopicPath.length > MAX_TAXONOMY_DEPTH) {
      throw new ImportError(
        'VALIDATION_ERROR',
        422,
        `O caminho taxonômico excede o limite de ${MAX_TAXONOMY_DEPTH} níveis.`,
      );
    }

    let subjectRow = cache?.subjectByNorm.get(normalizedSubject);
    if (!subjectRow) {
      const [dbSubject] = await tx
        .select({ id: subjects.id, archivedAt: subjects.archivedAt })
        .from(subjects)
        .where(and(eq(subjects.userId, userId), eq(subjects.normalizedName, normalizedSubject)))
        .limit(1);
      if (dbSubject) {
        subjectRow = dbSubject;
        cache?.subjectByNorm.set(normalizedSubject, dbSubject);
      }
    }

    if (subjectRow && subjectRow.archivedAt !== null) {
      throw new ImportError(
        'VALIDATION_ERROR',
        422,
        `A matéria "${cleanedSubject}" existe mas está desativada. Reative-a ou mapeie para outra categoria.`,
      );
    }

    if (!subjectRow) {
      let sortOrder: number;
      if (cache && cache.nextSubjectSortOrder.value !== null) {
        sortOrder = cache.nextSubjectSortOrder.value;
        cache.nextSubjectSortOrder.value += 1;
      } else {
        const [maxOrder] = await tx
          .select({ maxSort: sql<number>`coalesce(max(${subjects.sortOrder}), -1)` })
          .from(subjects)
          .where(eq(subjects.userId, userId));
        sortOrder = Number(maxOrder?.maxSort ?? -1) + 1;
        if (cache) cache.nextSubjectSortOrder.value = sortOrder + 1;
      }

      const [insertedSubject] = await tx
        .insert(subjects)
        .values({
          userId,
          name: cleanedSubject,
          normalizedName: normalizedSubject,
          sortOrder,
        })
        .returning({ id: subjects.id, archivedAt: subjects.archivedAt });

      if (!insertedSubject) {
        throw new ImportError(
          'INTERNAL_ERROR',
          500,
          'Falha ao criar matéria durante a importação.',
        );
      }
      subjectRow = insertedSubject;
      cache?.subjectByNorm.set(normalizedSubject, insertedSubject);
      createdCount += 1;
    }

    let currentParentId: string | null = null;

    for (const segment of rawTopicPath) {
      const cleanedSegment = cleanTaxonomyLabel(segment);
      const normalizedSegment = normalizeTaxonomyLabel(cleanedSegment);
      const parentIdSnapshot: string | null = currentParentId;
      const parentCacheKey = `${subjectRow.id}|${parentIdSnapshot ?? 'ROOT'}`;
      const nodeCacheKey = `${parentCacheKey}|${normalizedSegment}`;

      const parentCondition =
        parentIdSnapshot === null
          ? isNull(topicNodes.parentId)
          : eq(topicNodes.parentId, parentIdSnapshot);

      let nodeRow: { id: string; archivedAt: Date | null } | undefined =
        cache?.nodeByKey.get(nodeCacheKey);

      if (!nodeRow) {
        const foundNodes = await tx
          .select({ id: topicNodes.id, archivedAt: topicNodes.archivedAt })
          .from(topicNodes)
          .where(
            and(
              eq(topicNodes.userId, userId),
              eq(topicNodes.subjectId, subjectRow.id),
              parentCondition,
              eq(topicNodes.normalizedName, normalizedSegment),
            ),
          )
          .limit(1);
        nodeRow = foundNodes[0];
        if (nodeRow) {
          cache?.nodeByKey.set(nodeCacheKey, nodeRow);
        }
      }

      if (nodeRow && nodeRow.archivedAt !== null) {
        throw new ImportError(
          'VALIDATION_ERROR',
          422,
          `O assunto "${cleanedSegment}" existe neste ramo mas está desativado. Reative-o ou mapeie para outra categoria.`,
        );
      }

      let resolvedNodeId: string;

      if (nodeRow) {
        resolvedNodeId = nodeRow.id;
      } else {
        let sortOrder: number;
        const cachedNextSort = cache?.nextNodeSortByParent.get(parentCacheKey);
        if (cache && cachedNextSort !== undefined) {
          sortOrder = cachedNextSort;
          cache.nextNodeSortByParent.set(parentCacheKey, cachedNextSort + 1);
        } else {
          const [maxSortRow] = await tx
            .select({ maxSort: sql<number>`coalesce(max(${topicNodes.sortOrder}), -1)` })
            .from(topicNodes)
            .where(
              and(
                eq(topicNodes.userId, userId),
                eq(topicNodes.subjectId, subjectRow.id),
                parentCondition,
              ),
            );
          sortOrder = Number(maxSortRow?.maxSort ?? -1) + 1;
          cache?.nextNodeSortByParent.set(parentCacheKey, sortOrder + 1);
        }

        const insertedNodes: Array<{ id: string; archivedAt: Date | null }> = await tx
          .insert(topicNodes)
          .values({
            userId,
            subjectId: subjectRow.id,
            parentId: parentIdSnapshot,
            name: cleanedSegment,
            normalizedName: normalizedSegment,
            sortOrder,
          })
          .returning({ id: topicNodes.id, archivedAt: topicNodes.archivedAt });

        const insertedNode = insertedNodes[0];
        if (!insertedNode) {
          throw new ImportError(
            'INTERNAL_ERROR',
            500,
            'Falha ao criar assunto na árvore durante a importação.',
          );
        }

        // Mantem topic_node_closure em 1 unico bulk insert usando ancestrais em cache
        let parentAncestors: Array<{ ancestorId: string; depth: number }> = [];
        if (parentIdSnapshot !== null) {
          const cachedAncestors = cache?.ancestorsByNodeId.get(parentIdSnapshot);
          if (cachedAncestors) {
            parentAncestors = cachedAncestors;
          } else {
            parentAncestors = await tx
              .select({
                ancestorId: topicNodeClosure.ancestorId,
                depth: topicNodeClosure.depth,
              })
              .from(topicNodeClosure)
              .where(eq(topicNodeClosure.descendantId, parentIdSnapshot));
            cache?.ancestorsByNodeId.set(parentIdSnapshot, parentAncestors);
          }
        }

        const newClosureRows = [
          {
            ancestorId: insertedNode.id,
            descendantId: insertedNode.id,
            depth: 0,
          },
          ...parentAncestors.map((anc) => ({
            ancestorId: anc.ancestorId,
            descendantId: insertedNode.id,
            depth: anc.depth + 1,
          })),
        ];

        await tx.insert(topicNodeClosure).values(newClosureRows);

        cache?.nodeByKey.set(nodeCacheKey, insertedNode);
        cache?.ancestorsByNodeId.set(
          insertedNode.id,
          newClosureRows.map((r) => ({ ancestorId: r.ancestorId, depth: r.depth })),
        );

        resolvedNodeId = insertedNode.id;
        createdCount += 1;
      }

      currentParentId = resolvedNodeId;
    }

    return {
      subjectId: subjectRow.id,
      topicNodeId: currentParentId,
      createdCount,
    };
  }

  async commitImport(
    userId: string,
    rawRequest: CommitImportRequest,
    hooks?: { beforeFinalCommit?: () => Promise<void> | void },
  ): Promise<ImportCommitResult> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsedReq = commitImportRequestSchema.safeParse(rawRequest);
    if (!parsedReq.success) {
      throw new ImportError(
        'VALIDATION_ERROR',
        422,
        parsedReq.error.issues[0]?.message ?? 'Parâmetros de confirmação inválidos.',
      );
    }

    const request = parsedReq.data;

    try {
      return await withTransaction(this.db, async (tx) => {
        // Serializa operacoes estruturais/importacao do mesmo usuario
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

        // Controle atomico de idempotencia (impede duplo clique e confirmacao concorrente)
        const [claimedBatch] = await tx
          .update(importBatches)
          .set({ status: 'COMMITTING' })
          .where(
            and(
              eq(importBatches.id, request.previewBatchId),
              eq(importBatches.userId, validUserId),
              eq(importBatches.status, 'PREVIEWED'),
            ),
          )
          .returning();

        if (!claimedBatch) {
          const [existing] = await tx
            .select({
              id: importBatches.id,
              status: importBatches.status,
              examId: importBatches.examId,
            })
            .from(importBatches)
            .where(
              and(
                eq(importBatches.id, request.previewBatchId),
                eq(importBatches.userId, validUserId),
              ),
            )
            .limit(1);

          if (!existing) {
            throw new ImportError('NOT_FOUND', 404, 'Lote de pré-visualização não encontrado.');
          }
          if (existing.status === 'COMMITTED') {
            throw new ImportError(
              'ALREADY_COMMITTED',
              409,
              'Esta importação já foi confirmada anteriormente.',
              { batchId: existing.id, examId: existing.examId },
            );
          }
          if (existing.status === 'CANCELLED') {
            throw new ImportError(
              'CONFLICT',
              409,
              'Esta pré-visualização foi cancelada e não pode ser confirmada.',
            );
          }
          throw new ImportError(
            'CONFLICT',
            409,
            'Esta importação não está mais disponível para confirmação.',
          );
        }

        // Aplica eventuais overrides de metadados revisados na previa e revalida tudo no servidor
        const storedPayload = claimedBatch.rawPayload as ExamImportPayload;
        const effectivePayload: ExamImportPayload = {
          ...storedPayload,
          exam: {
            ...storedPayload.exam,
            title: request.examOverrides?.title ?? storedPayload.exam.title,
            contest:
              request.examOverrides?.contest !== undefined
                ? request.examOverrides.contest
                : storedPayload.exam.contest,
            board:
              request.examOverrides?.board !== undefined
                ? request.examOverrides.board
                : storedPayload.exam.board,
            taken_at: request.examOverrides?.taken_at ?? storedPayload.exam.taken_at,
          },
        };

        const liveTaxonomyTree = await new TaxonomyService(tx).getTaxonomyTree(validUserId, {
          includeInactive: false,
        });
        const revalidation = runImportValidationPipeline(
          JSON.stringify(effectivePayload),
          liveTaxonomyTree,
        );

        if (!revalidation.parsedPayload || revalidation.blockingErrorCount > 0) {
          const blockingErrors = revalidation.issues
            .filter((i) => i.severity === 'ERROR')
            .map((i) => ({
              questionNumber: i.questionNumber ?? null,
              field: i.fieldPath,
              code: i.code,
              message: i.message,
            }));
          throw new ImportError(
            'BLOCKING_ERRORS_PRESENT',
            422,
            `Não é possível confirmar: existem ${revalidation.blockingErrorCount} erro(s) impeditivo(s).`,
            {
              blockingErrorCount: revalidation.blockingErrorCount,
              blockingErrors,
            },
          );
        }

        // Verifica duplicidade exata de hash em outro lote COMMITTED
        const [duplicateCommitted] = await tx
          .select({ id: importBatches.id, examId: importBatches.examId })
          .from(importBatches)
          .where(
            and(
              eq(importBatches.userId, validUserId),
              eq(importBatches.sourceHash, claimedBatch.sourceHash),
              eq(importBatches.status, 'COMMITTED'),
            ),
          )
          .limit(1);

        if (duplicateCommitted && !request.overrideDuplicateHash) {
          throw new ImportError(
            'DUPLICATE_CONFIRMATION_REQUIRED',
            409,
            'Este arquivo JSON já foi importado anteriormente. Marque a confirmação explícita de duplicidade para criar uma nova cópia.',
            { existingBatchId: duplicateCommitted.id, existingExamId: duplicateCommitted.examId },
          );
        }

        // Valida que todas as categorias desconhecidas receberam decisao explicita do usuario
        const resolvedUnknownMap = new Map<
          string,
          {
            subjectId: string | null;
            topicNodeId: string | null;
            action: 'MAPPED_EXISTING' | 'CREATED_NEW' | 'UNCLASSIFIED';
          }
        >();

        let createdCategoriesCount = 0;

        // Pre-popula cache de taxonomia em memoria a partir da liveTaxonomyTree ja carregada
        const categoryTxCache = {
          subjectByNorm: new Map<string, { id: string; archivedAt: Date | null }>(),
          nodeByKey: new Map<string, { id: string; archivedAt: Date | null }>(),
          ancestorsByNodeId: new Map<string, Array<{ ancestorId: string; depth: number }>>(),
          nextSubjectSortOrder: { value: null as number | null },
          nextNodeSortByParent: new Map<string, number>(),
        };

        let maxSubjSort = -1;
        const walkTree = (
          subjId: string,
          parentId: string | null,
          nodes: typeof liveTaxonomyTree[number]['children'],
          parentAncestors: Array<{ ancestorId: string; depth: number }>,
        ) => {
          const parentKey = `${subjId}|${parentId ?? 'ROOT'}`;
          let maxSort = -1;
          for (const node of nodes) {
            const normName = normalizeTaxonomyLabel(node.name);
            categoryTxCache.nodeByKey.set(`${parentKey}|${normName}`, {
              id: node.id,
              archivedAt: null,
            });
            const selfAncestors = [
              { ancestorId: node.id, depth: 0 },
              ...parentAncestors.map((anc) => ({
                ancestorId: anc.ancestorId,
                depth: anc.depth + 1,
              })),
            ];
            categoryTxCache.ancestorsByNodeId.set(node.id, selfAncestors);
            if (node.sortOrder > maxSort) maxSort = node.sortOrder;
            if (node.children.length > 0) {
              walkTree(subjId, node.id, node.children, selfAncestors);
            }
          }
          categoryTxCache.nextNodeSortByParent.set(parentKey, maxSort + 1);
        };

        for (const subj of liveTaxonomyTree) {
          categoryTxCache.subjectByNorm.set(normalizeTaxonomyLabel(subj.name), {
            id: subj.id,
            archivedAt: null,
          });
          if (subj.sortOrder > maxSubjSort) maxSubjSort = subj.sortOrder;
          walkTree(subj.id, null, subj.children, []);
        }
        categoryTxCache.nextSubjectSortOrder.value = maxSubjSort + 1;

        for (const unknownGroup of revalidation.unknownCategories) {
          const decision: CategoryResolutionItem | undefined =
            request.categoryResolutions[unknownGroup.pathKey];

          if (!decision) {
            throw new ImportError(
              'UNRESOLVED_CATEGORIES',
              422,
              `Resolva a classificação desconhecida "${unknownGroup.displayPath}" antes de confirmar.`,
              { pathKey: unknownGroup.pathKey, displayPath: unknownGroup.displayPath },
            );
          }

          if (decision.action === 'LEAVE_UNCLASSIFIED') {
            resolvedUnknownMap.set(unknownGroup.pathKey, {
              subjectId: null,
              topicNodeId: null,
              action: 'UNCLASSIFIED',
            });
          } else if (decision.action === 'MAP_EXISTING') {
            const [targetSubject] = await tx
              .select({ id: subjects.id, archivedAt: subjects.archivedAt })
              .from(subjects)
              .where(and(eq(subjects.id, decision.subjectId), eq(subjects.userId, validUserId)))
              .limit(1);

            if (!targetSubject || targetSubject.archivedAt !== null) {
              throw new ImportError(
                'VALIDATION_ERROR',
                422,
                `Matéria selecionada para "${unknownGroup.displayPath}" não existe ou está desativada.`,
              );
            }

            let resolvedTopicId: string | null = null;
            if (decision.topicNodeId) {
              const [targetTopic] = await tx
                .select({
                  id: topicNodes.id,
                  subjectId: topicNodes.subjectId,
                  archivedAt: topicNodes.archivedAt,
                })
                .from(topicNodes)
                .where(
                  and(eq(topicNodes.id, decision.topicNodeId), eq(topicNodes.userId, validUserId)),
                )
                .limit(1);

              if (
                !targetTopic ||
                targetTopic.archivedAt !== null ||
                targetTopic.subjectId !== targetSubject.id
              ) {
                throw new ImportError(
                  'VALIDATION_ERROR',
                  422,
                  `Assunto selecionado para "${unknownGroup.displayPath}" é inválido ou não pertence à matéria escolhida.`,
                );
              }
              resolvedTopicId = targetTopic.id;
            }

            resolvedUnknownMap.set(unknownGroup.pathKey, {
              subjectId: targetSubject.id,
              topicNodeId: resolvedTopicId,
              action: 'MAPPED_EXISTING',
            });
          } else if (decision.action === 'CREATE_CATEGORY') {
            const ensured = await this.ensureCategoryPathInTx(
              tx,
              validUserId,
              unknownGroup.rawSubject,
              unknownGroup.rawTopicPath,
              categoryTxCache,
            );
            createdCategoriesCount += ensured.createdCount;
            resolvedUnknownMap.set(unknownGroup.pathKey, {
              subjectId: ensured.subjectId,
              topicNodeId: ensured.topicNodeId,
              action: 'CREATED_NEW',
            });
          }
        }

        // 1. Cria a prova na tabela `exams`
        const validPayload = revalidation.parsedPayload;
        const scoring = validPayload.exam.scoring_rule ?? {
          points_per_correct: 1,
          points_per_wrong: 0,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL' as const,
          allow_negative_score: true,
        };

        const hasIncompleteOfficial = revalidation.summary.missingOfficialAnswerCount > 0;
        const [createdExam] = await tx
          .insert(exams)
          .values({
            userId: validUserId,
            name: validPayload.exam.title,
            contestName: validPayload.exam.contest ?? null,
            board: validPayload.exam.board ?? null,
            institution: validPayload.exam.institution ?? null,
            examYear: validPayload.exam.year ?? null,
            takenAt: deriveTakenAtDate(validPayload.exam),
            description: buildExamDescription(validPayload),
            expectedQuestionCount:
              validPayload.exam.expected_question_count ?? validPayload.questions.length,
            originType: validPayload.exam.origin_type,
            evaluationMode: validPayload.exam.evaluation_mode,
            pointsPerCorrect: toNumericString(scoring.points_per_correct),
            pointsPerWrong: toNumericString(scoring.points_per_wrong),
            pointsPerBlank: toNumericString(scoring.points_per_blank),
            voidPolicy: scoring.void_policy,
            allowNegativeScore: scoring.allow_negative_score,
            status: hasIncompleteOfficial ? 'INCOMPLETE' : 'DRAFT',
          })
          .returning();

        if (!createdExam) {
          throw new ImportError('INTERNAL_ERROR', 500, 'Falha ao persistir prova importada.');
        }

        // 2. Bulk insert das questoes em `exam_questions`
        const insertedQuestions = await tx
          .insert(examQuestions)
          .values(
            validPayload.questions.map((q) => {
              const attemptState = q.user_attempt?.answer_state ?? 'MISSING';
              const selectedAnswer =
                attemptState === 'ANSWERED' && q.user_attempt?.selected_answer
                  ? q.user_attempt.selected_answer.trim().toUpperCase()
                  : null;
              const isVoid = q.official_answer.status === 'VOID';
              const officialAnswer =
                !isVoid && q.official_answer.value
                  ? q.official_answer.value.trim().toUpperCase()
                  : null;

              const reviewReasons: string[] = [];
              if (q.official_answer.status === 'MISSING') reviewReasons.push('Gabarito ausente');
              if (q.official_answer.status === 'REVIEW_REQUIRED') {
                reviewReasons.push(q.official_answer.notes ?? 'Gabarito requer revisão');
              }
              if (q.uncertainty) reviewReasons.push(q.uncertainty);

              const normalizedOptions =
                q.question_type === 'TRUE_FALSE'
                  ? [
                      { key: 'TRUE', text: 'Certo' },
                      { key: 'FALSE', text: 'Errado' },
                    ]
                  : (q.options ?? []).map((opt) => ({
                      key: opt.key.trim().toUpperCase(),
                      text: opt.text ?? null,
                    }));

              return {
                userId: validUserId,
                examId: createdExam.id,
                questionNumber: q.question_number,
                questionType: q.question_type,
                statement: q.statement,
                optionsJson: normalizedOptions,
                answerState: attemptState,
                selectedAnswer,
                officialAnswer,
                isVoid,
                voidCustomPoints:
                  q.void_custom_points != null ? toNumericString(q.void_custom_points) : null,
                weight: toNumericString(q.weight),
                additionalInfo: {
                  sourceId: q.source_id ?? null,
                  pageReference: q.page_reference ?? null,
                  complementaryContent: q.complementary_content ?? null,
                  hasImages: q.has_images,
                  imageNotes: q.image_notes ?? null,
                  comment: q.comment ?? null,
                  uncertainty: q.uncertainty ?? null,
                  officialAnswerStatus: q.official_answer.status,
                  officialAnswerNotes: q.official_answer.notes ?? null,
                  classificationConfidence: q.classification?.confidence ?? null,
                  classificationNotes: q.classification?.notes ?? null,
                },
                needsReview: reviewReasons.length > 0,
                reviewReason: reviewReasons.length > 0 ? reviewReasons.join(' | ') : null,
                dataSource: 'JSON_IMPORT' as const,
                importBatchId: claimedBatch.id,
              };
            }),
          )
          .returning({
            id: examQuestions.id,
            questionNumber: examQuestions.questionNumber,
          });

        const questionIdByNumber = new Map<number, string>();
        for (const inserted of insertedQuestions) {
          questionIdByNumber.set(inserted.questionNumber, inserted.id);
        }

        // 3. Bulk insert das classificacoes primarias em `question_classifications`
        const classificationRows: Array<{
          userId: string;
          examQuestionId: string;
          subjectId: string;
          topicNodeId: string | null;
          isPrimary: boolean;
        }> = [];

        const itemUpdates: Array<{
          questionNumber: number;
          resolvedSubjectId: string | null;
          resolvedTopicNodeId: string | null;
          resolutionAction: 'MATCHED' | 'MAPPED_EXISTING' | 'CREATED_NEW' | 'UNCLASSIFIED';
          examQuestionId: string;
        }> = [];

        let classifiedQuestionsCount = 0;
        let unclassifiedQuestionsCount = 0;

        for (const preview of revalidation.questionPreviews) {
          const examQuestionId = questionIdByNumber.get(preview.questionNumber);
          if (!examQuestionId) continue;

          if (preview.category.status === 'MATCHED' && preview.category.resolvedSubjectId) {
            classificationRows.push({
              userId: validUserId,
              examQuestionId,
              subjectId: preview.category.resolvedSubjectId,
              topicNodeId: preview.category.resolvedTopicNodeId,
              isPrimary: true,
            });
            classifiedQuestionsCount += 1;
            itemUpdates.push({
              questionNumber: preview.questionNumber,
              resolvedSubjectId: preview.category.resolvedSubjectId,
              resolvedTopicNodeId: preview.category.resolvedTopicNodeId,
              resolutionAction: 'MATCHED',
              examQuestionId,
            });
          } else if (preview.category.status === 'UNKNOWN') {
            const resolved = resolvedUnknownMap.get(preview.category.pathKey);
            if (resolved && resolved.subjectId) {
              classificationRows.push({
                userId: validUserId,
                examQuestionId,
                subjectId: resolved.subjectId,
                topicNodeId: resolved.topicNodeId,
                isPrimary: true,
              });
              classifiedQuestionsCount += 1;
              itemUpdates.push({
                questionNumber: preview.questionNumber,
                resolvedSubjectId: resolved.subjectId,
                resolvedTopicNodeId: resolved.topicNodeId,
                resolutionAction: resolved.action,
                examQuestionId,
              });
            } else {
              unclassifiedQuestionsCount += 1;
              itemUpdates.push({
                questionNumber: preview.questionNumber,
                resolvedSubjectId: null,
                resolvedTopicNodeId: null,
                resolutionAction: 'UNCLASSIFIED',
                examQuestionId,
              });
            }
          } else {
            unclassifiedQuestionsCount += 1;
            itemUpdates.push({
              questionNumber: preview.questionNumber,
              resolvedSubjectId: null,
              resolvedTopicNodeId: null,
              resolutionAction: 'UNCLASSIFIED',
              examQuestionId,
            });
          }
        }

        if (classificationRows.length > 0) {
          await tx.insert(questionClassifications).values(classificationRows);
        }

        // Hook opcional para testes de rollback transacional
        if (hooks?.beforeFinalCommit) {
          await hooks.beforeFinalCommit();
        }

        // 4. Atualiza `import_items` em lote unico (evita N round-trips em bancos remotos como Neon)
        if (itemUpdates.length > 0) {
          const valuesTuples = itemUpdates.map(
            (upd) =>
              sql`(${upd.questionNumber}::int, ${upd.resolvedSubjectId}::uuid, ${upd.resolvedTopicNodeId}::uuid, ${upd.resolutionAction}::text, ${upd.examQuestionId}::uuid)`,
          );
          await tx.execute(sql`
            UPDATE import_items AS ii
            SET
              resolved_subject_id = v.resolved_subject_id,
              resolved_topic_node_id = v.resolved_topic_node_id,
              resolution_action = v.resolution_action,
              exam_question_id = v.exam_question_id
            FROM (VALUES ${sql.join(valuesTuples, sql`, `)}) AS v(
              question_number,
              resolved_subject_id,
              resolved_topic_node_id,
              resolution_action,
              exam_question_id
            )
            WHERE ii.batch_id = ${claimedBatch.id}::uuid
              AND ii.question_number = v.question_number
          `);
        }

        // 5. Finaliza lote como COMMITTED
        const committedAt = new Date();
        const finalSummary = {
          examName: createdExam.name,
          errorCount: 0,
          warningCount: revalidation.warningCount,
          infoCount: revalidation.infoCount,
          importedQuestionsCount: insertedQuestions.length,
          classifiedQuestionsCount,
          unclassifiedQuestionsCount,
          createdCategoriesCount,
        };

        await tx
          .update(importBatches)
          .set({
            status: 'COMMITTED',
            examId: createdExam.id,
            committedAt,
            summaryJson: finalSummary,
          })
          .where(eq(importBatches.id, claimedBatch.id));

        await this.auditRepo.record(
          validUserId,
          {
            entityType: 'IMPORT_BATCH',
            entityId: claimedBatch.id,
            action: 'IMPORT_COMMITTED',
            afterJson: {
              examId: createdExam.id,
              examName: createdExam.name,
              importedQuestionsCount: insertedQuestions.length,
              createdCategoriesCount,
            },
          },
          tx,
        );

        return {
          batchId: claimedBatch.id,
          examId: createdExam.id,
          examName: createdExam.name,
          importedQuestionsCount: insertedQuestions.length,
          classifiedQuestionsCount,
          unclassifiedQuestionsCount,
          createdCategoriesCount,
          warningCount: revalidation.warningCount,
          committedAt: committedAt.toISOString(),
        };
      });
    } catch (err) {
      // Erros de validacao recuperaveis deixam o lote em PREVIEWED (rollback ja restaurou)
      if (err instanceof ImportError) {
        throw err;
      }

      // Falha inesperada de persistencia: marca o lote como FAILED fora da transacao revertida
      const message = err instanceof Error ? err.message : 'Erro interno ao persistir importação.';
      await this.db
        .update(importBatches)
        .set({
          status: 'FAILED',
          errorLog: [{ code: 'PERSISTENCE_FAILURE', message }],
        })
        .where(
          and(
            eq(importBatches.id, request.previewBatchId),
            eq(importBatches.userId, validUserId),
            eq(importBatches.status, 'PREVIEWED'),
          ),
        );

      throw new ImportError(
        'INTERNAL_ERROR',
        500,
        'Falha transacional ao gravar a importação. Nenhum registro parcial foi salvo.',
      );
    }
  }

  async cancelImport(
    userId: string,
    batchId: string,
  ): Promise<{ batchId: string; status: 'CANCELLED' }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validBatchId = assertValidUuid(batchId, 'batchId');

    return withTransaction(this.db, async (tx) => {
      const [updated] = await tx
        .update(importBatches)
        .set({ status: 'CANCELLED' })
        .where(
          and(
            eq(importBatches.id, validBatchId),
            eq(importBatches.userId, validUserId),
            eq(importBatches.status, 'PREVIEWED'),
          ),
        )
        .returning({ id: importBatches.id });

      if (!updated) {
        const [existing] = await tx
          .select({ id: importBatches.id, status: importBatches.status })
          .from(importBatches)
          .where(and(eq(importBatches.id, validBatchId), eq(importBatches.userId, validUserId)))
          .limit(1);

        if (!existing) {
          throw new ImportError('NOT_FOUND', 404, 'Lote de importação não encontrado.');
        }
        throw new ImportError(
          'CONFLICT',
          409,
          `Não é possível cancelar um lote no estado "${existing.status}".`,
        );
      }

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'IMPORT_BATCH',
          entityId: validBatchId,
          action: 'IMPORT_CANCELLED',
        },
        tx,
      );

      return { batchId: updated.id, status: 'CANCELLED' };
    });
  }

  async listHistory(userId: string, limit = 25): Promise<ImportHistoryItem[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const safeLimit = Math.min(Math.max(1, limit), 100);

    const rows = await this.db
      .select({
        id: importBatches.id,
        examId: importBatches.examId,
        schemaVersion: importBatches.schemaVersion,
        promptVersion: importBatches.promptVersion,
        inputMethod: importBatches.inputMethod,
        fileName: importBatches.fileName,
        status: importBatches.status,
        questionCount: importBatches.questionCount,
        summaryJson: importBatches.summaryJson,
        createdAt: importBatches.createdAt,
        committedAt: importBatches.committedAt,
      })
      .from(importBatches)
      .where(eq(importBatches.userId, validUserId))
      .orderBy(desc(importBatches.createdAt))
      .limit(safeLimit);

    const examIds = rows.map((r) => r.examId).filter((id): id is string => id !== null);
    const examNameMap = new Map<string, string>();
    if (examIds.length > 0) {
      const linkedExams = await this.db
        .select({ id: exams.id, name: exams.name })
        .from(exams)
        .where(and(eq(exams.userId, validUserId), inArray(exams.id, examIds)));
      for (const ex of linkedExams) {
        examNameMap.set(ex.id, ex.name);
      }
    }

    return rows.map((row) => {
      const summary = (row.summaryJson ?? {}) as Record<string, unknown>;
      const examName =
        (row.examId ? examNameMap.get(row.examId) : null) ??
        (typeof summary.examName === 'string' ? summary.examName : null);

      return {
        id: row.id,
        examId: row.examId,
        examName,
        schemaVersion: row.schemaVersion,
        promptVersion: row.promptVersion,
        inputMethod: row.inputMethod,
        fileName: row.fileName,
        status: row.status,
        questionCount: row.questionCount,
        errorCount: typeof summary.errorCount === 'number' ? summary.errorCount : 0,
        warningCount: typeof summary.warningCount === 'number' ? summary.warningCount : 0,
        createdAt: row.createdAt.toISOString(),
        committedAt: row.committedAt ? row.committedAt.toISOString() : null,
      };
    });
  }

  async getBatchDetail(userId: string, batchId: string): Promise<ImportBatchDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validBatchId = assertValidUuid(batchId, 'batchId');

    const [batch] = await this.db
      .select()
      .from(importBatches)
      .where(and(eq(importBatches.id, validBatchId), eq(importBatches.userId, validUserId)))
      .limit(1);

    if (!batch) {
      throw new ImportError('NOT_FOUND', 404, 'Relatório de importação não encontrado.');
    }

    let examName: string | null = null;
    if (batch.examId) {
      const [examRow] = await this.db
        .select({ name: exams.name })
        .from(exams)
        .where(and(eq(exams.id, batch.examId), eq(exams.userId, validUserId)))
        .limit(1);
      examName = examRow?.name ?? null;
    }

    const items = await this.db
      .select()
      .from(importItems)
      .where(eq(importItems.batchId, batch.id))
      .orderBy(importItems.questionNumber);

    const summary = (batch.summaryJson ?? null) as Record<string, unknown> | null;
    if (!examName && summary && typeof summary.examName === 'string') {
      examName = summary.examName;
    }

    return {
      id: batch.id,
      examId: batch.examId,
      examName,
      schemaVersion: batch.schemaVersion,
      promptVersion: batch.promptVersion,
      inputMethod: batch.inputMethod,
      fileName: batch.fileName,
      status: batch.status,
      questionCount: batch.questionCount,
      errorCount: typeof summary?.errorCount === 'number' ? summary.errorCount : 0,
      warningCount: typeof summary?.warningCount === 'number' ? summary.warningCount : 0,
      createdAt: batch.createdAt.toISOString(),
      committedAt: batch.committedAt ? batch.committedAt.toISOString() : null,
      sourceHash: batch.sourceHash,
      summary,
      errorLog: batch.errorLog,
      items: items.map((item) => ({
        id: item.id,
        questionNumber: item.questionNumber,
        validationStatus: item.validationStatus,
        rawSubjectName: item.rawSubjectName,
        rawTopicPath: item.rawTopicPath,
        resolvedSubjectId: item.resolvedSubjectId,
        resolvedTopicNodeId: item.resolvedTopicNodeId,
        resolutionAction: item.resolutionAction,
        examQuestionId: item.examQuestionId,
        validationMessages: item.validationMessages,
      })),
    };
  }
}
