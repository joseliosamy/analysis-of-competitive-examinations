import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AssessmentService } from '@/modules/assessment/service';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  contestCutoffObservations,
  contestLocalities,
  contestModalities,
  contestRoles,
  contestScoreDistributions,
  contestSources,
  contestSummonsEvents,
  contestVacancies,
  historicalContests,
  historicalImportBatches,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import {
  HISTORICAL_CONTEST_SCHEMA_VERSION,
  type HistoricalValidationIssue,
  SCORE_SCOPES,
  type ScoreScope,
  validateHistoricalContestJson,
} from './contract';
import { CutoffSimulatorError } from './errors';
import {
  analyzeSummonsScenario,
  compareUserScoreWithObservation,
  type CutoffComparisonResult,
  estimateRankRangeFromDistribution,
  type ObservationForSimulation,
  type RankEstimationResult,
  type SummonsEventForScenario,
  type SummonsScenarioAnalysis,
} from './simulation-rules';

export const commitHistoricalImportSchema = z
  .object({
    previewBatchId: z.string().uuid('ID de pré-visualização inválido.'),
    overrideDuplicateHash: z.boolean().default(false),
    allowWarnings: z.boolean().default(true),
    targetContestId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const runSimulationInputSchema = z
  .object({
    sourceExamId: z.string().uuid().nullable().optional(),
    manualScore: z.number().finite().min(-1000).max(10_000).nullable().optional(),
    manualMaxScore: z.number().finite().positive().max(10_000).nullable().optional(),
    scoreScope: z.enum(SCORE_SCOPES).default('OBJECTIVE'),
    contestId: z.string().uuid().nullable().optional(),
    roleId: z.string().uuid().nullable().optional(),
    localityId: z.string().uuid().nullable().optional(),
    /** Nota LGPD: modalidade selecionada e usada apenas em memoria para consulta, NUNCA persistida! */
    modalityId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.sourceExamId && (val.manualScore === null || val.manualScore === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['manualScore'],
        message: 'Informe uma pontuação manual ou selecione uma avaliação realizada.',
      });
    }
  });

export type RunSimulationInput = z.infer<typeof runSimulationInputSchema>;

export interface HistoricalImportPreviewDto {
  previewBatchId: string | null;
  sourceHash: string;
  schemaVersion: string;
  canCommit: boolean;
  duplicateBatchFound: {
    batchId: string;
    committedAt: string;
  } | null;
  contestPreview: {
    name: string;
    institution: string;
    board: string | null;
    examYear: number;
    status: string;
  } | null;
  matchingExistingContest: {
    id: string;
    name: string;
    examYear: number;
  } | null;
  summary: {
    rolesCount: number;
    localitiesCount: number;
    modalitiesCount: number;
    sourcesCount: number;
    vacanciesCount: number;
    cutoffObservationsCount: number;
    summonsEventsCount: number;
    scoreDistributionPointsCount: number;
    blockingErrorCount: number;
    warningCount: number;
  };
  issues: HistoricalValidationIssue[];
}

export interface HistoricalContestCatalogItemDto {
  id: string;
  name: string;
  institution: string;
  institutionAcronym: string | null;
  administrativeSphere: string;
  board: string | null;
  editalNumber: string | null;
  examYear: number;
  examDate: string | null;
  homologationDate: string | null;
  status: string;
  validityMonths: number | null;
  extensionDate: string | null;
  originalEditalUrl: string | null;
  roles: Array<{
    id: string;
    name: string;
    specialty: string | null;
    code: string | null;
  }>;
  localities: Array<{
    id: string;
    name: string;
    scopeLevel: string;
    stateCode: string | null;
    applicationCitiesNote: string | null;
  }>;
  modalities: Array<{
    id: string;
    code: string;
    name: string;
    isDefaultWideCompetition: boolean;
    alternationRulesNote: string | null;
  }>;
  counts: {
    observations: number;
    supersededObservations: number;
    summonsEvents: number;
    distributionPoints: number;
    sources: number;
  };
}

export interface UserExamScoreOptionDto {
  examId: string;
  name: string;
  contestName: string | null;
  board: string | null;
  takenAt: string;
  originType: string;
  status: string;
  netScore: number;
  maxPossibleScore: number;
  overallAccuracyPct: number | null;
}

export interface LocalityComparisonRowDto {
  localityId: string;
  localityName: string;
  scopeLevel: string;
  applicationCitiesNote: string | null;
  immediateVacancies: number | null;
  reserveListLimit: number | null;
  modalityName: string;
  referenceType: string | null;
  referenceScore: number | null;
  maxScore: number | null;
  pointDifference: number | null;
  dataAvailabilityStatus: string;
}

export interface EditionSeriesItemDto {
  contestId: string;
  contestName: string;
  examYear: number;
  board: string | null;
  localityName: string;
  observationType: string;
  scoreValue: number | null;
  maxScore: number | null;
  pointDifference: number | null;
  verificationStatus: string;
  sourceTitle: string | null;
}

export interface SimulationResultDto {
  inputSummary: {
    scoreSource: 'USER_EXAM' | 'MANUAL';
    sourceExamId: string | null;
    sourceExamName: string | null;
    sourceExamContestName: string | null;
    sourceExamBoard: string | null;
    sourceExamOriginType: string | null;
    scoreValue: number;
    maxScore: number | null;
    scoreScope: ScoreScope;
  };
  autoMatchWarning: string | null;
  overallMatchLevel: 'EXACT' | 'PARTIAL' | 'INSUFFICIENT_DATA';
  comparisons: CutoffComparisonResult[];
  supersededCountInScope: number;
  editionSeries: EditionSeriesItemDto[];
  localityComparison: LocalityComparisonRowDto[];
  rankEstimation: RankEstimationResult;
  summonsScenario: SummonsScenarioAnalysis;
  privacyNotice: string;
}

function toNumOrNull(val: string | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function computeCanonicalHash(rawJson: string): string {
  const normalized = (() => {
    try {
      return JSON.stringify(JSON.parse(rawJson));
    } catch {
      return rawJson.trim();
    }
  })();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export class CutoffSimulatorService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async previewHistoricalImport(
    userId: string,
    rawJsonText: string,
  ): Promise<HistoricalImportPreviewDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validation = validateHistoricalContestJson(rawJsonText);
    const sourceHash = computeCanonicalHash(rawJsonText);

    const [duplicateBatch] = await this.db
      .select({
        id: historicalImportBatches.id,
        committedAt: historicalImportBatches.committedAt,
        createdAt: historicalImportBatches.createdAt,
      })
      .from(historicalImportBatches)
      .where(
        and(
          eq(historicalImportBatches.userId, validUserId),
          eq(historicalImportBatches.sourceHash, sourceHash),
          eq(historicalImportBatches.status, 'COMMITTED'),
        ),
      )
      .orderBy(desc(historicalImportBatches.committedAt))
      .limit(1);

    let matchingContest: { id: string; name: string; examYear: number } | null = null;
    if (validation.payload) {
      const c = validation.payload.contest;
      const existingRows = await this.db
        .select({
          id: historicalContests.id,
          name: historicalContests.name,
          examYear: historicalContests.examYear,
          institution: historicalContests.institution,
        })
        .from(historicalContests)
        .where(
          and(
            eq(historicalContests.userId, validUserId),
            eq(historicalContests.examYear, c.exam_year),
          ),
        );

      const match = existingRows.find(
        (r) =>
          r.name.trim().toLowerCase() === c.name.trim().toLowerCase() ||
          r.institution.trim().toLowerCase() === c.institution.trim().toLowerCase(),
      );
      if (match) {
        matchingContest = { id: match.id, name: match.name, examYear: match.examYear };
      }
    }

    let previewBatchId: string | null = null;
    if (validation.ok && validation.payload) {
      const [inserted] = await this.db
        .insert(historicalImportBatches)
        .values({
          userId: validUserId,
          schemaVersion: HISTORICAL_CONTEST_SCHEMA_VERSION,
          promptVersion: validation.payload.prompt_version ?? null,
          researchedAt: validation.payload.researched_at ?? null,
          sourceHash,
          status: 'PREVIEWED',
          rawPayload: validation.payload,
          summaryJson: validation.summary,
          errorLog: validation.issues,
        })
        .returning({ id: historicalImportBatches.id });
      previewBatchId = inserted?.id ?? null;
    }

    return {
      previewBatchId,
      sourceHash,
      schemaVersion: HISTORICAL_CONTEST_SCHEMA_VERSION,
      canCommit: validation.ok && previewBatchId !== null,
      duplicateBatchFound: duplicateBatch
        ? {
            batchId: duplicateBatch.id,
            committedAt: (duplicateBatch.committedAt ?? duplicateBatch.createdAt).toISOString(),
          }
        : null,
      contestPreview: validation.payload
        ? {
            name: validation.payload.contest.name,
            institution: validation.payload.contest.institution,
            board: validation.payload.contest.board ?? null,
            examYear: validation.payload.contest.exam_year,
            status: validation.payload.contest.status,
          }
        : null,
      matchingExistingContest: matchingContest,
      summary: validation.summary,
      issues: validation.issues,
    };
  }

  async commitHistoricalImport(
    userId: string,
    rawInput: unknown,
  ): Promise<{
    batchId: string;
    contestId: string;
    contestName: string;
    insertedObservationsCount: number;
    supersededObservationsCount: number;
    insertedEventsCount: number;
    insertedDistributionPointsCount: number;
  }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsed = commitHistoricalImportSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new CutoffSimulatorError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Parâmetros de importação inválidos.',
      );
    }
    const input = parsed.data;

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [claimed] = await tx
        .update(historicalImportBatches)
        .set({ status: 'COMMITTING' })
        .where(
          and(
            eq(historicalImportBatches.id, input.previewBatchId),
            eq(historicalImportBatches.userId, validUserId),
            eq(historicalImportBatches.status, 'PREVIEWED'),
          ),
        )
        .returning();

      if (!claimed) {
        const [existing] = await tx
          .select({ status: historicalImportBatches.status })
          .from(historicalImportBatches)
          .where(
            and(
              eq(historicalImportBatches.id, input.previewBatchId),
              eq(historicalImportBatches.userId, validUserId),
            ),
          )
          .limit(1);
        if (!existing) {
          throw new CutoffSimulatorError(
            'NOT_FOUND',
            404,
            'Lote de pré-visualização histórica não encontrado.',
          );
        }
        throw new CutoffSimulatorError(
          'ALREADY_PROCESSED',
          409,
          `Este lote já está no estado ${existing.status}.`,
        );
      }

      const [dup] = await tx
        .select({ id: historicalImportBatches.id })
        .from(historicalImportBatches)
        .where(
          and(
            eq(historicalImportBatches.userId, validUserId),
            eq(historicalImportBatches.sourceHash, claimed.sourceHash),
            eq(historicalImportBatches.status, 'COMMITTED'),
          ),
        )
        .limit(1);

      if (dup && !input.overrideDuplicateHash) {
        throw new CutoffSimulatorError(
          'DUPLICATE_HASH',
          409,
          'Este mesmo JSON histórico já foi importado anteriormente. Confirme explicitamente para reimportar.',
        );
      }

      const revalidated = validateHistoricalContestJson(JSON.stringify(claimed.rawPayload));
      if (!revalidated.ok || !revalidated.payload) {
        throw new CutoffSimulatorError(
          'VALIDATION_ERROR',
          422,
          'O lote contém erros impeditivos e não pode ser gravado.',
        );
      }
      if (!input.allowWarnings && revalidated.summary.warningCount > 0) {
        throw new CutoffSimulatorError(
          'WARNINGS_NOT_ACCEPTED',
          422,
          'Confirme o aceite dos avisos antes de prosseguir.',
        );
      }

      const data = revalidated.payload;

      // 1. Cria ou reutiliza concurso existente (quando explicitamente informado em targetContestId)
      let contestRow: { id: string; name: string };
      if (input.targetContestId) {
        const [target] = await tx
          .select({ id: historicalContests.id, name: historicalContests.name })
          .from(historicalContests)
          .where(
            and(
              eq(historicalContests.id, input.targetContestId),
              eq(historicalContests.userId, validUserId),
            ),
          )
          .limit(1);
        if (!target) {
          throw new CutoffSimulatorError(
            'NOT_FOUND',
            404,
            'Concurso de destino para atualização não encontrado.',
          );
        }
        contestRow = target;
      } else {
        const [insertedContest] = await tx
          .insert(historicalContests)
          .values({
            userId: validUserId,
            name: data.contest.name,
            institution: data.contest.institution,
            institutionAcronym: data.contest.institution_acronym ?? null,
            administrativeSphere: data.contest.administrative_sphere,
            board: data.contest.board ?? null,
            editalNumber: data.contest.edital_number ?? null,
            editalYear: data.contest.edital_year ?? null,
            examYear: data.contest.exam_year,
            examDate: data.contest.exam_date ?? null,
            homologationDate: data.contest.homologation_date ?? null,
            status: data.contest.status,
            validityMonths: data.contest.validity_months ?? null,
            extensionDate: data.contest.extension_date ?? null,
            originalEditalUrl: data.contest.original_edital_url ?? null,
            notes: data.contest.notes ?? null,
            importBatchId: claimed.id,
          })
          .returning({ id: historicalContests.id, name: historicalContests.name });
        contestRow = insertedContest!;
      }

      // 2. Insere fontes documentais
      const sourceIdByKey = new Map<string, string>();
      for (const s of data.sources) {
        const [row] = await tx
          .insert(contestSources)
          .values({
            userId: validUserId,
            contestId: contestRow.id,
            sourceCategory: s.source_category,
            title: s.title,
            url: s.url ?? null,
            publisher: s.publisher ?? null,
            publishedAt: s.published_at ?? null,
            consultedAt: s.consulted_at ?? null,
            pageOrSection: s.page_or_section ?? null,
            documentVersion: s.document_version ?? null,
            extractionNotes: s.extraction_notes ?? null,
            availabilityStatus: s.availability_status,
            importBatchId: claimed.id,
          })
          .returning({ id: contestSources.id });
        sourceIdByKey.set(s.key, row!.id);
      }

      // 3. Reaproveita ou cria cargos, localidades e modalidades dentro do concurso
      const existingRoles = await tx
        .select()
        .from(contestRoles)
        .where(
          and(eq(contestRoles.userId, validUserId), eq(contestRoles.contestId, contestRow.id)),
        );
      const roleIdByKey = new Map<string, string>();
      for (const r of data.roles) {
        const found = existingRoles.find(
          (ex) =>
            ex.name.trim().toLowerCase() === r.name.trim().toLowerCase() &&
            (ex.specialty ?? '').trim().toLowerCase() === (r.specialty ?? '').trim().toLowerCase(),
        );
        if (found) {
          roleIdByKey.set(r.key, found.id);
        } else {
          const [row] = await tx
            .insert(contestRoles)
            .values({
              userId: validUserId,
              contestId: contestRow.id,
              name: r.name,
              code: r.code ?? null,
              specialty: r.specialty ?? null,
              area: r.area ?? null,
              schooling: r.schooling ?? null,
              workload: r.workload ?? null,
              requirements: r.requirements ?? null,
              career: r.career ?? null,
            })
            .returning({ id: contestRoles.id });
          roleIdByKey.set(r.key, row!.id);
        }
      }

      const existingLocalities = await tx
        .select()
        .from(contestLocalities)
        .where(
          and(
            eq(contestLocalities.userId, validUserId),
            eq(contestLocalities.contestId, contestRow.id),
          ),
        );
      const localityIdByKey = new Map<string, string>();
      for (const l of data.localities) {
        const found = existingLocalities.find(
          (ex) =>
            ex.name.trim().toLowerCase() === l.name.trim().toLowerCase() &&
            ex.scopeLevel === l.scope_level,
        );
        if (found) {
          localityIdByKey.set(l.key, found.id);
        } else {
          const [row] = await tx
            .insert(contestLocalities)
            .values({
              userId: validUserId,
              contestId: contestRow.id,
              scopeLevel: l.scope_level,
              name: l.name,
              stateCode: l.state_code ?? null,
              regionName: l.region_name ?? null,
              administrativeUnit: l.administrative_unit ?? null,
              applicationCitiesNote: l.application_cities_note ?? null,
            })
            .returning({ id: contestLocalities.id });
          localityIdByKey.set(l.key, row!.id);
        }
      }

      const existingModalities = await tx
        .select()
        .from(contestModalities)
        .where(
          and(
            eq(contestModalities.userId, validUserId),
            eq(contestModalities.contestId, contestRow.id),
          ),
        );
      const modalityIdByKey = new Map<string, string>();
      for (const m of data.modalities) {
        const found = existingModalities.find(
          (ex) => ex.code.trim().toLowerCase() === m.code.trim().toLowerCase(),
        );
        if (found) {
          modalityIdByKey.set(m.key, found.id);
        } else {
          const [row] = await tx
            .insert(contestModalities)
            .values({
              userId: validUserId,
              contestId: contestRow.id,
              code: m.code,
              name: m.name,
              alternationRulesNote: m.alternation_rules_note ?? null,
              isDefaultWideCompetition: m.is_default_wide_competition,
            })
            .returning({ id: contestModalities.id });
          modalityIdByKey.set(m.key, row!.id);
        }
      }

      // 4. Vagas
      if (data.vacancies.length > 0) {
        await tx.insert(contestVacancies).values(
          data.vacancies.map((v) => ({
            userId: validUserId,
            contestId: contestRow.id,
            roleId: roleIdByKey.get(v.role_key)!,
            localityId: localityIdByKey.get(v.locality_key)!,
            modalityId: modalityIdByKey.get(v.modality_key)!,
            immediateVacancies: v.immediate_vacancies ?? null,
            reservedVacancies: v.reserved_vacancies ?? null,
            reserveListLimit: v.reserve_list_limit ?? null,
            maxRankedCount: v.max_ranked_count ?? null,
            availabilityStatus: v.availability_status,
            sourceId: v.source_key ? (sourceIdByKey.get(v.source_key) ?? null) : null,
            importBatchId: claimed.id,
          })),
        );
      }

      // 5. Observacoes de corte com versionamento e superseding (NUNCA sobrescreve silenciosamente — §6.4)
      let supersededObservationsCount = 0;
      for (const o of data.cutoff_observations) {
        const roleId = roleIdByKey.get(o.role_key)!;
        const localityId = localityIdByKey.get(o.locality_key)!;
        const modalityId = modalityIdByKey.get(o.modality_key)!;

        let nextVersion = 1;
        let previousCurrentIds: string[] = [];

        if (o.supersedes_previous) {
          const prevRows = await tx
            .select({
              id: contestCutoffObservations.id,
              version: contestCutoffObservations.version,
            })
            .from(contestCutoffObservations)
            .where(
              and(
                eq(contestCutoffObservations.userId, validUserId),
                eq(contestCutoffObservations.contestId, contestRow.id),
                eq(contestCutoffObservations.roleId, roleId),
                eq(contestCutoffObservations.localityId, localityId),
                eq(contestCutoffObservations.modalityId, modalityId),
                eq(contestCutoffObservations.observationType, o.observation_type),
                eq(contestCutoffObservations.scoreScope, o.score_scope),
                eq(contestCutoffObservations.isCurrent, true),
              ),
            );
          if (prevRows.length > 0) {
            previousCurrentIds = prevRows.map((p) => p.id);
            nextVersion = Math.max(...prevRows.map((p) => p.version)) + 1;
          }
        }

        const [insertedObs] = await tx
          .insert(contestCutoffObservations)
          .values({
            userId: validUserId,
            contestId: contestRow.id,
            roleId,
            localityId,
            modalityId,
            observationType: o.observation_type,
            stageName: o.stage_name,
            scoreScope: o.score_scope,
            scoreValue:
              o.score_value !== null && o.score_value !== undefined
                ? o.score_value.toFixed(4)
                : null,
            maxScore:
              o.max_score !== null && o.max_score !== undefined ? o.max_score.toFixed(4) : null,
            formulaReference: o.formula_reference ?? null,
            rankPosition: o.rank_position ?? null,
            applicableVacancies: o.applicable_vacancies ?? null,
            rankedCount: o.ranked_count ?? null,
            eventDate: o.event_date ?? null,
            publishedAt: o.published_at ?? null,
            verificationStatus: o.verification_status,
            dataAvailabilityStatus: o.data_availability_status,
            isCurrent: true,
            version: nextVersion,
            retificationNote: o.retification_note ?? null,
            sourceId: o.source_key ? (sourceIdByKey.get(o.source_key) ?? null) : null,
            importBatchId: claimed.id,
          })
          .returning({ id: contestCutoffObservations.id });

        if (previousCurrentIds.length > 0 && insertedObs) {
          await tx
            .update(contestCutoffObservations)
            .set({
              isCurrent: false,
              verificationStatus: 'SUPERSEDED',
              supersededById: insertedObs.id,
            })
            .where(inArray(contestCutoffObservations.id, previousCurrentIds));
          supersededObservationsCount += previousCurrentIds.length;
        }
      }

      // 6. Eventos de convocacao / nomeacao / posse
      if (data.summons_events.length > 0) {
        await tx.insert(contestSummonsEvents).values(
          data.summons_events.map((ev) => ({
            userId: validUserId,
            contestId: contestRow.id,
            roleId: roleIdByKey.get(ev.role_key)!,
            localityId: localityIdByKey.get(ev.locality_key)!,
            modalityId: modalityIdByKey.get(ev.modality_key)!,
            eventType: ev.event_type,
            eventDate: ev.event_date,
            label: ev.label,
            reachedRankPosition: ev.reached_rank_position ?? null,
            reachedScore:
              ev.reached_score !== null && ev.reached_score !== undefined
                ? ev.reached_score.toFixed(4)
                : null,
            summonedCount: ev.summoned_count ?? null,
            additionalVacanciesCount: ev.additional_vacancies_count ?? null,
            alternationNote: ev.alternation_note ?? null,
            verificationStatus: ev.verification_status,
            sourceId: ev.source_key ? (sourceIdByKey.get(ev.source_key) ?? null) : null,
            importBatchId: claimed.id,
          })),
        );
      }

      // 7. Distribuicao anonimizada de notas (Nivel 2)
      if (data.score_distributions.length > 0) {
        await tx.insert(contestScoreDistributions).values(
          data.score_distributions.map((pt) => ({
            userId: validUserId,
            contestId: contestRow.id,
            roleId: roleIdByKey.get(pt.role_key)!,
            localityId: localityIdByKey.get(pt.locality_key)!,
            modalityId: modalityIdByKey.get(pt.modality_key)!,
            scoreScope: pt.score_scope,
            maxScore:
              pt.max_score !== null && pt.max_score !== undefined ? pt.max_score.toFixed(4) : null,
            rankPosition: pt.rank_position,
            scoreValue: pt.score_value.toFixed(4),
            verificationStatus: pt.verification_status,
            sourceId: pt.source_key ? (sourceIdByKey.get(pt.source_key) ?? null) : null,
            importBatchId: claimed.id,
          })),
        );
      }

      const committedAt = new Date();
      await tx
        .update(historicalImportBatches)
        .set({
          status: 'COMMITTED',
          committedAt,
          summaryJson: {
            ...revalidated.summary,
            contestId: contestRow.id,
            contestName: contestRow.name,
            supersededObservationsCount,
          },
        })
        .where(eq(historicalImportBatches.id, claimed.id));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'HISTORICAL_CONTEST',
          entityId: contestRow.id,
          action: input.targetContestId
            ? 'HISTORICAL_CONTEST_UPDATED'
            : 'HISTORICAL_CONTEST_IMPORTED',
          afterJson: {
            batchId: claimed.id,
            contestName: contestRow.name,
            observations: data.cutoff_observations.length,
            supersededObservationsCount,
            events: data.summons_events.length,
            distributionPoints: data.score_distributions.length,
          },
        },
        tx,
      );

      return {
        batchId: claimed.id,
        contestId: contestRow.id,
        contestName: contestRow.name,
        insertedObservationsCount: data.cutoff_observations.length,
        supersededObservationsCount,
        insertedEventsCount: data.summons_events.length,
        insertedDistributionPointsCount: data.score_distributions.length,
      };
    });
  }

  async listContestsCatalog(userId: string): Promise<HistoricalContestCatalogItemDto[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const contests = await this.db
      .select()
      .from(historicalContests)
      .where(eq(historicalContests.userId, validUserId))
      .orderBy(desc(historicalContests.examYear), asc(historicalContests.name));

    if (contests.length === 0) return [];
    const contestIds = contests.map((c) => c.id);

    const [roles, localities, modalities, obsCounts, eventCounts, distCounts, sourceCounts] =
      await Promise.all([
        this.db
          .select({
            id: contestRoles.id,
            contestId: contestRoles.contestId,
            name: contestRoles.name,
            specialty: contestRoles.specialty,
            code: contestRoles.code,
          })
          .from(contestRoles)
          .where(
            and(eq(contestRoles.userId, validUserId), inArray(contestRoles.contestId, contestIds)),
          ),
        this.db
          .select({
            id: contestLocalities.id,
            contestId: contestLocalities.contestId,
            name: contestLocalities.name,
            scopeLevel: contestLocalities.scopeLevel,
            stateCode: contestLocalities.stateCode,
            applicationCitiesNote: contestLocalities.applicationCitiesNote,
          })
          .from(contestLocalities)
          .where(
            and(
              eq(contestLocalities.userId, validUserId),
              inArray(contestLocalities.contestId, contestIds),
            ),
          ),
        this.db
          .select({
            id: contestModalities.id,
            contestId: contestModalities.contestId,
            code: contestModalities.code,
            name: contestModalities.name,
            isDefaultWideCompetition: contestModalities.isDefaultWideCompetition,
            alternationRulesNote: contestModalities.alternationRulesNote,
          })
          .from(contestModalities)
          .where(
            and(
              eq(contestModalities.userId, validUserId),
              inArray(contestModalities.contestId, contestIds),
            ),
          ),
        this.db
          .select({
            contestId: contestCutoffObservations.contestId,
            currentCount: sql<number>`count(*) filter (where ${contestCutoffObservations.isCurrent} = true)::int`,
            supersededCount: sql<number>`count(*) filter (where ${contestCutoffObservations.isCurrent} = false)::int`,
          })
          .from(contestCutoffObservations)
          .where(
            and(
              eq(contestCutoffObservations.userId, validUserId),
              inArray(contestCutoffObservations.contestId, contestIds),
            ),
          )
          .groupBy(contestCutoffObservations.contestId),
        this.db
          .select({
            contestId: contestSummonsEvents.contestId,
            total: sql<number>`count(*)::int`,
          })
          .from(contestSummonsEvents)
          .where(
            and(
              eq(contestSummonsEvents.userId, validUserId),
              inArray(contestSummonsEvents.contestId, contestIds),
            ),
          )
          .groupBy(contestSummonsEvents.contestId),
        this.db
          .select({
            contestId: contestScoreDistributions.contestId,
            total: sql<number>`count(*)::int`,
          })
          .from(contestScoreDistributions)
          .where(
            and(
              eq(contestScoreDistributions.userId, validUserId),
              inArray(contestScoreDistributions.contestId, contestIds),
            ),
          )
          .groupBy(contestScoreDistributions.contestId),
        this.db
          .select({
            contestId: contestSources.contestId,
            total: sql<number>`count(*)::int`,
          })
          .from(contestSources)
          .where(
            and(
              eq(contestSources.userId, validUserId),
              inArray(contestSources.contestId, contestIds),
            ),
          )
          .groupBy(contestSources.contestId),
      ]);

    const rolesByContest = new Map<string, HistoricalContestCatalogItemDto['roles']>();
    for (const r of roles) {
      const list = rolesByContest.get(r.contestId) ?? [];
      list.push({ id: r.id, name: r.name, specialty: r.specialty, code: r.code });
      rolesByContest.set(r.contestId, list);
    }

    const localitiesByContest = new Map<string, HistoricalContestCatalogItemDto['localities']>();
    for (const l of localities) {
      const list = localitiesByContest.get(l.contestId) ?? [];
      list.push({
        id: l.id,
        name: l.name,
        scopeLevel: l.scopeLevel,
        stateCode: l.stateCode,
        applicationCitiesNote: l.applicationCitiesNote,
      });
      localitiesByContest.set(l.contestId, list);
    }

    const modalitiesByContest = new Map<string, HistoricalContestCatalogItemDto['modalities']>();
    for (const m of modalities) {
      const list = modalitiesByContest.get(m.contestId) ?? [];
      list.push({
        id: m.id,
        code: m.code,
        name: m.name,
        isDefaultWideCompetition: m.isDefaultWideCompetition,
        alternationRulesNote: m.alternationRulesNote,
      });
      modalitiesByContest.set(m.contestId, list);
    }

    const obsCountByContest = new Map(
      obsCounts.map((o) => [
        o.contestId,
        {
          current: Number(o.currentCount ?? 0),
          superseded: Number(o.supersededCount ?? 0),
        },
      ]),
    );
    const eventCountByContest = new Map(eventCounts.map((e) => [e.contestId, Number(e.total ?? 0)]));
    const distCountByContest = new Map(distCounts.map((d) => [d.contestId, Number(d.total ?? 0)]));
    const sourceCountByContest = new Map(
      sourceCounts.map((s) => [s.contestId, Number(s.total ?? 0)]),
    );

    return contests.map((c) => {
      const obsStat = obsCountByContest.get(c.id);
      return {
        id: c.id,
        name: c.name,
        institution: c.institution,
        institutionAcronym: c.institutionAcronym,
        administrativeSphere: c.administrativeSphere,
        board: c.board,
        editalNumber: c.editalNumber,
        examYear: c.examYear,
        examDate: c.examDate,
        homologationDate: c.homologationDate,
        status: c.status,
        validityMonths: c.validityMonths,
        extensionDate: c.extensionDate,
        originalEditalUrl: c.originalEditalUrl,
        roles: rolesByContest.get(c.id) ?? [],
        localities: localitiesByContest.get(c.id) ?? [],
        modalities: modalitiesByContest.get(c.id) ?? [],
        counts: {
          observations: obsStat?.current ?? 0,
          supersededObservations: obsStat?.superseded ?? 0,
          summonsEvents: eventCountByContest.get(c.id) ?? 0,
          distributionPoints: distCountByContest.get(c.id) ?? 0,
          sources: sourceCountByContest.get(c.id) ?? 0,
        },
      };
    });
  }

  async listImportHistory(userId: string) {
    const validUserId = assertValidUuid(userId, 'userId');
    const rows = await this.db
      .select({
        id: historicalImportBatches.id,
        schemaVersion: historicalImportBatches.schemaVersion,
        promptVersion: historicalImportBatches.promptVersion,
        researchedAt: historicalImportBatches.researchedAt,
        status: historicalImportBatches.status,
        summaryJson: historicalImportBatches.summaryJson,
        createdAt: historicalImportBatches.createdAt,
        committedAt: historicalImportBatches.committedAt,
      })
      .from(historicalImportBatches)
      .where(eq(historicalImportBatches.userId, validUserId))
      .orderBy(desc(historicalImportBatches.createdAt))
      .limit(30);

    return rows.map((r) => ({
      id: r.id,
      schemaVersion: r.schemaVersion,
      promptVersion: r.promptVersion,
      researchedAt: r.researchedAt,
      status: r.status,
      summary: (r.summaryJson ?? null) as Record<string, unknown> | null,
      createdAt: r.createdAt.toISOString(),
      committedAt: r.committedAt ? r.committedAt.toISOString() : null,
    }));
  }

  async listUserExamsForSimulator(userId: string): Promise<UserExamScoreOptionDto[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const list = await new AssessmentService(this.db).listUserExamsWithSummary(validUserId);
    return list.map((ex) => ({
      examId: ex.id,
      name: ex.name,
      contestName: ex.contestName,
      board: ex.board,
      takenAt: ex.takenAt,
      originType: ex.originType,
      status: ex.status,
      netScore: ex.summary.netScore,
      maxPossibleScore: ex.summary.maxPossibleScore,
      overallAccuracyPct: ex.summary.overallAccuracyPct,
    }));
  }

  async runSimulation(userId: string, rawInput: unknown): Promise<SimulationResultDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsed = runSimulationInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new CutoffSimulatorError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Parâmetros de simulação inválidos.',
      );
    }
    const input = parsed.data;

    let userScore: number;
    let userMaxScore: number | null = input.manualMaxScore ?? null;
    let scoreSource: 'USER_EXAM' | 'MANUAL' = 'MANUAL';
    let sourceExamMeta: {
      id: string;
      name: string;
      contestName: string | null;
      board: string | null;
      originType: string;
    } | null = null;
    let autoMatchWarning: string | null = null;

    const [sourceExamResult, contests] = await Promise.all([
      input.sourceExamId
        ? new AssessmentService(this.db).getExamSummaryOnly(validUserId, input.sourceExamId)
        : Promise.resolve(null),
      this.db
        .select()
        .from(historicalContests)
        .where(eq(historicalContests.userId, validUserId)),
    ]);

    if (sourceExamResult) {
      scoreSource = 'USER_EXAM';
      userScore = sourceExamResult.summary.netScore;
      userMaxScore = sourceExamResult.summary.maxPossibleScore;
      sourceExamMeta = {
        id: sourceExamResult.exam.id,
        name: sourceExamResult.exam.name,
        contestName: sourceExamResult.exam.contestName,
        board: sourceExamResult.exam.board,
        originType: sourceExamResult.exam.originType,
      };
      if (
        (sourceExamResult.exam.originType === 'OWN_SIMULATED' ||
          sourceExamResult.exam.originType === 'THIRD_PARTY_SIMULATED') &&
        !input.contestId
      ) {
        autoMatchWarning =
          'A avaliação selecionada é um simulado genérico. Selecione explicitamente o concurso, cargo e localidade desejados antes de interpretar qualquer comparação.';
      }
    } else {
      userScore = input.manualScore!;
    }

    const emptyRank = estimateRankRangeFromDistribution(userScore, []);
    const emptySummons = analyzeSummonsScenario({
      immediateVacancies: null,
      reserveListLimit: null,
      estimatedRank: emptyRank,
      events: [],
    });
    const privacyNotice =
      'Privacidade (LGPD): a modalidade de concorrência selecionada é utilizada apenas em memória durante esta simulação e não é salva no seu perfil.';

    if (contests.length === 0) {
      return {
        inputSummary: {
          scoreSource,
          sourceExamId: sourceExamMeta?.id ?? null,
          sourceExamName: sourceExamMeta?.name ?? null,
          sourceExamContestName: sourceExamMeta?.contestName ?? null,
          sourceExamBoard: sourceExamMeta?.board ?? null,
          sourceExamOriginType: sourceExamMeta?.originType ?? null,
          scoreValue: userScore,
          maxScore: userMaxScore,
          scoreScope: input.scoreScope,
        },
        autoMatchWarning,
        overallMatchLevel: 'INSUFFICIENT_DATA',
        comparisons: [],
        supersededCountInScope: 0,
        editionSeries: [],
        localityComparison: [],
        rankEstimation: emptyRank,
        summonsScenario: emptySummons,
        privacyNotice,
      };
    }

    const contestIds = contests.map((c) => c.id);
    const [roles, localities, modalities, sources, allObs, vacancies, events, distributions] =
      await Promise.all([
        this.db
          .select()
          .from(contestRoles)
          .where(
            and(eq(contestRoles.userId, validUserId), inArray(contestRoles.contestId, contestIds)),
          ),
        this.db
          .select()
          .from(contestLocalities)
          .where(
            and(
              eq(contestLocalities.userId, validUserId),
              inArray(contestLocalities.contestId, contestIds),
            ),
          ),
        this.db
          .select()
          .from(contestModalities)
          .where(
            and(
              eq(contestModalities.userId, validUserId),
              inArray(contestModalities.contestId, contestIds),
            ),
          ),
        this.db
          .select()
          .from(contestSources)
          .where(
            and(
              eq(contestSources.userId, validUserId),
              inArray(contestSources.contestId, contestIds),
            ),
          ),
        this.db
          .select()
          .from(contestCutoffObservations)
          .where(
            and(
              eq(contestCutoffObservations.userId, validUserId),
              inArray(contestCutoffObservations.contestId, contestIds),
            ),
          ),
        this.db
          .select()
          .from(contestVacancies)
          .where(
            and(
              eq(contestVacancies.userId, validUserId),
              inArray(contestVacancies.contestId, contestIds),
            ),
          ),
        this.db
          .select()
          .from(contestSummonsEvents)
          .where(
            and(
              eq(contestSummonsEvents.userId, validUserId),
              inArray(contestSummonsEvents.contestId, contestIds),
            ),
          )
          .orderBy(asc(contestSummonsEvents.eventDate)),
        this.db
          .select()
          .from(contestScoreDistributions)
          .where(
            and(
              eq(contestScoreDistributions.userId, validUserId),
              inArray(contestScoreDistributions.contestId, contestIds),
            ),
          ),
      ]);

    const contestById = new Map(contests.map((c) => [c.id, c]));
    const roleById = new Map(roles.map((r) => [r.id, r]));
    const localityById = new Map(localities.map((l) => [l.id, l]));
    const modalityById = new Map(modalities.map((m) => [m.id, m]));
    const sourceById = new Map(sources.map((s) => [s.id, s]));

    const targetContestId = input.contestId ?? null;
    const targetRoleId = input.roleId ?? null;
    const targetLocalityId = input.localityId ?? null;
    const targetModalityId = input.modalityId ?? null;

    const currentObsRows = allObs.filter((o) => o.isCurrent);
    const supersededObsRows = allObs.filter(
      (o) => !o.isCurrent && (!targetContestId || o.contestId === targetContestId),
    );

    // Nivel 1: Comparacoes principais filtradas pelo contexto escolhido
    const scopedObs = currentObsRows.filter((o) => {
      if (targetContestId && o.contestId !== targetContestId) return false;
      if (targetRoleId && o.roleId !== targetRoleId) return false;
      if (targetLocalityId && o.localityId !== targetLocalityId) return false;
      if (targetModalityId && o.modalityId !== targetModalityId) return false;
      return true;
    });

    const mappedObs = (rows: typeof currentObsRows): ObservationForSimulation[] =>
      rows.map((o) => {
        const c = contestById.get(o.contestId)!;
        const r = roleById.get(o.roleId)!;
        const l = localityById.get(o.localityId)!;
        const m = modalityById.get(o.modalityId)!;
        const s = o.sourceId ? sourceById.get(o.sourceId) : undefined;
        return {
          id: o.id,
          contestId: c.id,
          contestName: c.name,
          institution: c.institution,
          board: c.board,
          examYear: c.examYear,
          roleId: r.id,
          roleName: r.name,
          specialty: r.specialty,
          localityId: l.id,
          localityName: l.name,
          scopeLevel: l.scopeLevel,
          applicationCitiesNote: l.applicationCitiesNote,
          modalityId: m.id,
          modalityCode: m.code,
          modalityName: m.name,
          observationType: o.observationType as ObservationForSimulation['observationType'],
          stageName: o.stageName,
          scoreScope: o.scoreScope as ScoreScope,
          scoreValue: toNumOrNull(o.scoreValue),
          maxScore: toNumOrNull(o.maxScore),
          rankPosition: o.rankPosition,
          applicableVacancies: o.applicableVacancies,
          publishedAt: o.publishedAt,
          eventDate: o.eventDate,
          verificationStatus:
            o.verificationStatus as ObservationForSimulation['verificationStatus'],
          dataAvailabilityStatus:
            o.dataAvailabilityStatus as ObservationForSimulation['dataAvailabilityStatus'],
          sourceTitle: s?.title ?? null,
          sourceUrl: s?.url ?? null,
          sourceCategory: (s?.sourceCategory as ObservationForSimulation['sourceCategory']) ?? null,
        };
      });

    const comparisons = mappedObs(scopedObs).map((obs) =>
      compareUserScoreWithObservation({
        userScore,
        userMaxScore,
        userScoreScope: input.scoreScope,
        requestedContestId: targetContestId,
        requestedRoleId: targetRoleId,
        requestedLocalityId: targetLocalityId,
        requestedModalityId: targetModalityId,
        obs,
      }),
    );

    const overallMatchLevel: SimulationResultDto['overallMatchLevel'] = comparisons.some(
      (c) => c.matchLevel === 'EXACT',
    )
      ? 'EXACT'
      : comparisons.some((c) => c.matchLevel === 'PARTIAL')
        ? 'PARTIAL'
        : 'INSUFFICIENT_DATA';

    // Serie historica entre edicoes/anos (mesmo nome de cargo e localidade quando possivel)
    const refRoleName = targetRoleId
      ? roleById.get(targetRoleId)?.name.trim().toLowerCase()
      : undefined;
    const refLocalityName = targetLocalityId
      ? localityById.get(targetLocalityId)?.name.trim().toLowerCase()
      : undefined;
    const refModalityCode = targetModalityId
      ? modalityById.get(targetModalityId)?.code.trim().toLowerCase()
      : undefined;

    const editionObsRows = currentObsRows.filter((o) => {
      if (
        o.observationType !== 'IMMEDIATE_VACANCIES_CUTOFF' &&
        o.observationType !== 'RESERVE_LIST_CUTOFF'
      ) {
        return false;
      }
      if (o.scoreScope !== input.scoreScope) return false;
      if (refRoleName && roleById.get(o.roleId)?.name.trim().toLowerCase() !== refRoleName) {
        return false;
      }
      if (
        refLocalityName &&
        localityById.get(o.localityId)?.name.trim().toLowerCase() !== refLocalityName
      ) {
        return false;
      }
      if (
        refModalityCode &&
        modalityById.get(o.modalityId)?.code.trim().toLowerCase() !== refModalityCode
      ) {
        return false;
      }
      return true;
    });

    const editionSeries: EditionSeriesItemDto[] = editionObsRows
      .map((o) => {
        const c = contestById.get(o.contestId)!;
        const s = o.sourceId ? sourceById.get(o.sourceId) : undefined;
        const sv = toNumOrNull(o.scoreValue);
        const ms = toNumOrNull(o.maxScore);
        const comparable =
          sv !== null &&
          (userMaxScore === null || ms === null || Math.abs(userMaxScore - ms) <= 0.01);
        return {
          contestId: c.id,
          contestName: c.name,
          examYear: c.examYear,
          board: c.board,
          localityName: localityById.get(o.localityId)?.name ?? 'Não informada',
          observationType: o.observationType,
          scoreValue: sv,
          maxScore: ms,
          pointDifference: comparable ? Math.round((userScore - sv!) * 100) / 100 : null,
          verificationStatus: o.verificationStatus,
          sourceTitle: s?.title ?? null,
        };
      })
      .sort((a, b) => a.examYear - b.examYear);

    // Comparacao por localidade / lotacao dentro do concurso selecionado (ou todos)
    const locScopeContestId = targetContestId ?? contests[0]?.id ?? null;
    const locRows = locScopeContestId
      ? localities.filter((l) => l.contestId === locScopeContestId)
      : [];
    const localityComparison: LocalityComparisonRowDto[] = locRows.map((l) => {
      const vac = vacancies.find(
        (v) =>
          v.localityId === l.id &&
          (!targetRoleId || v.roleId === targetRoleId) &&
          (!targetModalityId || v.modalityId === targetModalityId),
      );
      const cut = currentObsRows.find(
        (o) =>
          o.localityId === l.id &&
          (!targetRoleId || o.roleId === targetRoleId) &&
          (!targetModalityId || o.modalityId === targetModalityId) &&
          o.observationType === 'IMMEDIATE_VACANCIES_CUTOFF',
      );
      const modId = cut?.modalityId ?? vac?.modalityId ?? null;
      const mod = modId ? modalityById.get(modId) : undefined;
      const refScore = toNumOrNull(cut?.scoreValue);
      const maxScore = toNumOrNull(cut?.maxScore);
      const comparable =
        refScore !== null &&
        cut?.scoreScope === input.scoreScope &&
        (userMaxScore === null || maxScore === null || Math.abs(userMaxScore - maxScore) <= 0.01);

      return {
        localityId: l.id,
        localityName: l.name,
        scopeLevel: l.scopeLevel,
        applicationCitiesNote: l.applicationCitiesNote,
        immediateVacancies: vac?.immediateVacancies ?? null,
        reserveListLimit: vac?.reserveListLimit ?? null,
        modalityName: mod?.name ?? 'Não especificada',
        referenceType: cut?.observationType ?? null,
        referenceScore: refScore,
        maxScore,
        pointDifference: comparable ? Math.round((userScore - refScore!) * 100) / 100 : null,
        dataAvailabilityStatus:
          cut?.dataAvailabilityStatus ?? vac?.availabilityStatus ?? 'NOT_RESEARCHED',
      };
    });

    // Nivel 2: Estimativa de faixa de classificacao (somente quando existe distribuicao anonimizada real!)
    const scopedDist = distributions.filter((d) => {
      if (targetContestId && d.contestId !== targetContestId) return false;
      if (targetRoleId && d.roleId !== targetRoleId) return false;
      if (targetLocalityId && d.localityId !== targetLocalityId) return false;
      if (targetModalityId && d.modalityId !== targetModalityId) return false;
      if (d.scoreScope !== input.scoreScope) return false;
      return true;
    });

    const rankEstimation = estimateRankRangeFromDistribution(
      userScore,
      scopedDist.map((d) => ({
        rankPosition: d.rankPosition,
        scoreValue: Number(d.scoreValue),
      })),
    );

    // Nivel 3: Cenarios historicos de convocacao (convocacao != nomeacao != posse)
    const scopedEvents: SummonsEventForScenario[] = events
      .filter((ev) => {
        if (targetContestId && ev.contestId !== targetContestId) return false;
        if (targetRoleId && ev.roleId !== targetRoleId) return false;
        if (targetLocalityId && ev.localityId !== targetLocalityId) return false;
        if (targetModalityId && ev.modalityId !== targetModalityId) return false;
        return true;
      })
      .map((ev) => {
        const s = ev.sourceId ? sourceById.get(ev.sourceId) : undefined;
        return {
          id: ev.id,
          eventType: ev.eventType as SummonsEventForScenario['eventType'],
          eventDate: ev.eventDate,
          label: ev.label,
          reachedRankPosition: ev.reachedRankPosition,
          reachedScore: toNumOrNull(ev.reachedScore),
          summonedCount: ev.summonedCount,
          additionalVacanciesCount: ev.additionalVacanciesCount,
          alternationNote: ev.alternationNote,
          verificationStatus:
            ev.verificationStatus as SummonsEventForScenario['verificationStatus'],
          sourceTitle: s?.title ?? null,
          sourceUrl: s?.url ?? null,
        };
      });

    const matchingVacancy = vacancies.find((v) => {
      if (targetContestId && v.contestId !== targetContestId) return false;
      if (targetRoleId && v.roleId !== targetRoleId) return false;
      if (targetLocalityId && v.localityId !== targetLocalityId) return false;
      if (targetModalityId && v.modalityId !== targetModalityId) return false;
      return true;
    });

    const summonsScenario = analyzeSummonsScenario({
      immediateVacancies: matchingVacancy?.immediateVacancies ?? null,
      reserveListLimit: matchingVacancy?.reserveListLimit ?? null,
      estimatedRank: rankEstimation,
      events: scopedEvents,
    });

    return {
      inputSummary: {
        scoreSource,
        sourceExamId: sourceExamMeta?.id ?? null,
        sourceExamName: sourceExamMeta?.name ?? null,
        sourceExamContestName: sourceExamMeta?.contestName ?? null,
        sourceExamBoard: sourceExamMeta?.board ?? null,
        sourceExamOriginType: sourceExamMeta?.originType ?? null,
        scoreValue: userScore,
        maxScore: userMaxScore,
        scoreScope: input.scoreScope,
      },
      autoMatchWarning,
      overallMatchLevel,
      comparisons,
      supersededCountInScope: supersededObsRows.length,
      editionSeries,
      localityComparison,
      rankEstimation,
      summonsScenario,
      privacyNotice,
    };
  }
}
