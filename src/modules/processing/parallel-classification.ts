import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { invalidateTenantExamCache, invalidateTenantTaxonomyCache } from '@/lib/cache/tags';
import {
  ASSESSMENT_ENGINE_VERSION,
  evaluateExamQuestions,
  type QuestionType,
  type ScoringRuleConfig,
  type UserAnswerState,
  validateScoringConfiguration,
  type VoidPolicy,
} from '@/modules/assessment/engine';
import {
  DEFAULT_GEMINI_CLASSIFIER_MODEL,
  GeminiTaxonomyClassifier,
} from '@/modules/processing/classifier/gemini-classifier';
import {
  ClassifierRateLimitError,
  type ClassificationQuestionInput,
  type TaxonomyClassifier,
} from '@/modules/processing/classifier/types';
import { callGeminiWithRetry } from '@/modules/processing/gemini-client';
import { cleanTaxonomyLabel, normalizeTaxonomyLabel } from '@/modules/taxonomy/normalize';
import { TaxonomyService } from '@/modules/taxonomy/service';
import type { AppDatabase } from '@/server/db';
import {
  examEvaluations,
  examQuestions,
  exams,
  questionClassifications,
  subjects,
  topicNodes,
} from '@/server/db/schema';
import {
  loadCanonicalTaxonomyCatalog,
  seedCanonicalTaxonomy,
} from '@/server/db/seeds/canonical-taxonomy';

export interface ExamClassificationProgress {
  total: number;
  withSubject: number;
  withTopic: number;
  pending: number;
  status: 'COMPLETE' | 'IN_PROGRESS' | 'RETRY_NEEDED';
}

export interface PersistentClassificationResult {
  progress: ExamClassificationProgress;
  batchesProcessed: number;
  newlyClassified: number;
  pausedReason: string | null;
}

export interface RuleDiscoveryResult {
  confirmed: boolean;
  status: 'CONFIRMED' | 'PENDING_DISCOVERY' | 'UNCONFIRMED';
  reason: string | null;
}

async function ensureUserSubject(
  db: AppDatabase,
  taxonomy: TaxonomyService,
  userId: string,
  rawName: string,
): Promise<{ id: string; name: string }> {
  const cleaned = cleanTaxonomyLabel(rawName);
  const normalized = normalizeTaxonomyLabel(cleaned);
  const [existing] = await db
    .select({ id: subjects.id, name: subjects.name })
    .from(subjects)
    .where(and(eq(subjects.userId, userId), eq(subjects.normalizedName, normalized)))
    .limit(1);
  if (existing) return existing;

  try {
    const created = await taxonomy.createSubject(userId, { name: cleaned });
    return { id: created.id, name: created.name };
  } catch {
    const [retry] = await db
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.userId, userId), eq(subjects.normalizedName, normalized)))
      .limit(1);
    if (retry) return retry;
    throw new Error(`Não foi possível criar ou localizar a matéria "${cleaned}".`);
  }
}

async function ensureUserTopicPath(
  db: AppDatabase,
  taxonomy: TaxonomyService,
  userId: string,
  subjectId: string,
  segments: string[],
): Promise<string | null> {
  let parentId: string | null = null;
  for (const rawSeg of segments.slice(0, 4)) {
    const cleaned = cleanTaxonomyLabel(rawSeg);
    if (!cleaned) continue;
    const normalized = normalizeTaxonomyLabel(cleaned);
    const currentParentId: string | null = parentId;
    const parentClause = currentParentId
      ? eq(topicNodes.parentId, currentParentId)
      : isNull(topicNodes.parentId);
    const existingRows: Array<{ id: string }> = await db
      .select({ id: topicNodes.id })
      .from(topicNodes)
      .where(
        and(
          eq(topicNodes.userId, userId),
          eq(topicNodes.subjectId, subjectId),
          parentClause,
          eq(topicNodes.normalizedName, normalized),
        ),
      )
      .limit(1);
    const existing = existingRows[0];

    if (existing) {
      parentId = existing.id;
      continue;
    }

    try {
      const created = await taxonomy.createTopicNode(userId, {
        subjectId,
        parentId: currentParentId,
        name: cleaned,
      });
      parentId = created.id;
    } catch {
      const retryRows: Array<{ id: string }> = await db
        .select({ id: topicNodes.id })
        .from(topicNodes)
        .where(
          and(
            eq(topicNodes.userId, userId),
            eq(topicNodes.subjectId, subjectId),
            parentClause,
            eq(topicNodes.normalizedName, normalized),
          ),
        )
        .limit(1);
      const retry = retryRows[0];
      if (!retry) break;
      parentId = retry.id;
    }
  }
  return parentId;
}

/**
 * Camada 1 (imediata): vincula todas as questões às disciplinas oficiais impressas na capa
 * ou no perfil verificado da prova, garantindo desempenho imediato por disciplina.
 */
export async function applyImmediateExamDisciplines(
  db: AppDatabase,
  userId: string,
  examId: string,
  questionIdsByNumber: Map<number, string>,
  disciplines: Array<{ name: string; from: number; to: number }>,
): Promise<number> {
  if (!disciplines.length || questionIdsByNumber.size === 0) return 0;
  const taxonomy = new TaxonomyService(db);
  let linked = 0;

  for (const disc of disciplines) {
    const subj = await ensureUserSubject(db, taxonomy, userId, disc.name);
    for (let n = disc.from; n <= disc.to; n++) {
      const qId = questionIdsByNumber.get(n);
      if (!qId) continue;
      await db
        .insert(questionClassifications)
        .values({
          id: randomUUID(),
          userId,
          examQuestionId: qId,
          subjectId: subj.id,
          topicNodeId: null,
          isPrimary: true,
        })
        .onConflictDoNothing();
      linked++;
    }
  }

  if (linked > 0) {
    invalidateTenantTaxonomyCache(userId);
    invalidateTenantExamCache(userId, examId);
  }
  return linked;
}

async function computeAndPersistClassificationProgress(
  db: AppDatabase,
  userId: string,
  examId: string,
  fallbackStatus: 'IN_PROGRESS' | 'RETRY_NEEDED' = 'IN_PROGRESS',
): Promise<ExamClassificationProgress> {
  const [qRows, classifs, [latestEval]] = await Promise.all([
    db
      .select({ id: examQuestions.id })
      .from(examQuestions)
      .where(and(eq(examQuestions.examId, examId), eq(examQuestions.userId, userId))),
    db
      .select({
        examQuestionId: questionClassifications.examQuestionId,
        subjectId: questionClassifications.subjectId,
        topicNodeId: questionClassifications.topicNodeId,
      })
      .from(questionClassifications)
      .innerJoin(examQuestions, eq(examQuestions.id, questionClassifications.examQuestionId))
      .where(
        and(
          eq(examQuestions.examId, examId),
          eq(examQuestions.userId, userId),
          eq(questionClassifications.userId, userId),
          eq(questionClassifications.isPrimary, true),
        ),
      ),
    db
      .select({
        id: examEvaluations.id,
        detailsSnapshotJson: examEvaluations.detailsSnapshotJson,
      })
      .from(examEvaluations)
      .where(and(eq(examEvaluations.examId, examId), eq(examEvaluations.userId, userId)))
      .orderBy(desc(examEvaluations.evaluatedAt))
      .limit(1),
  ]);

  const total = qRows.length;
  const withSubject = classifs.length;
  const withTopic = classifs.filter((c) => Boolean(c.topicNodeId)).length;
  const pending = Math.max(0, total - withTopic);
  const progress: ExamClassificationProgress = {
    total,
    withSubject,
    withTopic,
    pending,
    status: pending === 0 && total > 0 ? 'COMPLETE' : fallbackStatus,
  };

  if (latestEval) {
    const prevDetails = ((latestEval.detailsSnapshotJson ?? {}) as Record<string, unknown>) || {};
    await db
      .update(examEvaluations)
      .set({
        detailsSnapshotJson: {
          ...prevDetails,
          classificationProgress: progress,
        },
      })
      .where(eq(examEvaluations.id, latestEval.id));
  }

  return progress;
}

function buildTopicSegments(
  matchedFullPath: string | null,
  suggestedSubject: string | null | undefined,
  suggestedPath: string[],
  officialSubjectName: string | null,
): { subjectName: string; topicSegments: string[] } {
  const canonicalSegments = matchedFullPath
    ? matchedFullPath
        .split(/\s*>\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  let subjectName = officialSubjectName || canonicalSegments[0] || suggestedSubject?.trim() || '';
  let rawTopics =
    canonicalSegments.length > 1
      ? canonicalSegments.slice(1)
      : suggestedPath.map((s) => s.trim()).filter(Boolean);

  if (suggestedSubject && suggestedSubject.includes('>')) {
    const parts = suggestedSubject
      .split(/\s*>\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!subjectName && parts[0]) subjectName = parts[0];
    if (rawTopics.length === 0 && parts.length > 1) rawTopics = parts.slice(1);
  }

  const normSubject = subjectName ? normalizeTaxonomyLabel(subjectName) : '';
  const dedupedTopics: string[] = [];
  for (const seg of rawTopics) {
    const norm = normalizeTaxonomyLabel(seg);
    if (!norm) continue;
    if (dedupedTopics.length === 0 && normSubject && norm === normSubject) continue;
    if (dedupedTopics.some((t) => normalizeTaxonomyLabel(t) === norm)) continue;
    dedupedTopics.push(seg);
  }

  return {
    subjectName: subjectName || 'A classificar',
    topicSegments: dedupedTopics.slice(0, 3),
  };
}

/**
 * Camada 2 (persistente e retomável): classifica em lotes com checkpoint o Assunto e Subassunto
 * de todas as questões cujo enunciado já foi extraído, preservando a Matéria oficial da prova
 * e nunca deixando questões silenciosamente esquecidas.
 */
export async function classifyExamQuestionsPersistently(
  db: AppDatabase,
  userId: string,
  examId: string,
  options?: {
    classifier?: TaxonomyClassifier;
    batchSize?: number;
    maxBatchesPerCall?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<PersistentClassificationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const classifier =
    options?.classifier ??
    (apiKey
      ? new GeminiTaxonomyClassifier({
          apiKey,
          model: process.env.GEMINI_CLASSIFIER_MODEL?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL,
        })
      : null);

  if (!classifier) {
    const progress = await computeAndPersistClassificationProgress(
      db,
      userId,
      examId,
      'RETRY_NEEDED',
    );
    return {
      progress,
      batchesProcessed: 0,
      newlyClassified: 0,
      pausedReason: 'Chave Gemini ausente para classificar assuntos e subassuntos.',
    };
  }

  const batchSize = Math.max(1, options?.batchSize ?? 10);
  const maxBatches = Math.max(1, options?.maxBatchesPerCall ?? 6);
  const sleep =
    options?.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let catalog = await loadCanonicalTaxonomyCatalog(db);
  if (catalog.length === 0) {
    await seedCanonicalTaxonomy(db);
    catalog = await loadCanonicalTaxonomyCatalog(db);
  }
  const catalogById = new Map(catalog.map((c) => [c.id, c]));

  const [qRows, existingClassifs, userSubjects] = await Promise.all([
    db
      .select({
        id: examQuestions.id,
        questionNumber: examQuestions.questionNumber,
        statement: examQuestions.statement,
        optionsJson: examQuestions.optionsJson,
        additionalInfo: examQuestions.additionalInfo,
      })
      .from(examQuestions)
      .where(and(eq(examQuestions.examId, examId), eq(examQuestions.userId, userId)))
      .orderBy(asc(examQuestions.questionNumber)),
    db
      .select({
        id: questionClassifications.id,
        examQuestionId: questionClassifications.examQuestionId,
        subjectId: questionClassifications.subjectId,
        topicNodeId: questionClassifications.topicNodeId,
      })
      .from(questionClassifications)
      .innerJoin(examQuestions, eq(examQuestions.id, questionClassifications.examQuestionId))
      .where(
        and(
          eq(examQuestions.examId, examId),
          eq(examQuestions.userId, userId),
          eq(questionClassifications.userId, userId),
          eq(questionClassifications.isPrimary, true),
        ),
      ),
    db
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(eq(subjects.userId, userId)),
  ]);

  const classifByQId = new Map(existingClassifs.map((c) => [c.examQuestionId, c]));
  const subjectNameById = new Map(userSubjects.map((s) => [s.id, s.name]));
  const taxonomy = new TaxonomyService(db);

  // Seleciona todas as questões que ainda não têm Assunto/Subassunto (topicNodeId == null)
  const pendingRows = qRows.filter((q) => {
    const cls = classifByQId.get(q.id);
    return !cls?.topicNodeId && Boolean(q.statement && q.statement.trim().length >= 8);
  });

  if (pendingRows.length === 0) {
    const progress = await computeAndPersistClassificationProgress(
      db,
      userId,
      examId,
      'RETRY_NEEDED',
    );
    return {
      progress,
      batchesProcessed: 0,
      newlyClassified: 0,
      pausedReason:
        progress.pending > 0
          ? 'Aguardando extração dos enunciados para concluir a classificação.'
          : null,
    };
  }

  let batchesProcessed = 0;
  let newlyClassified = 0;
  let pausedReason: string | null = null;

  for (
    let offset = 0;
    offset < pendingRows.length && batchesProcessed < maxBatches;
    offset += batchSize
  ) {
    const slice = pendingRows.slice(offset, offset + batchSize);
    const batchInputs: ClassificationQuestionInput[] = slice.map((q) => {
      const cls = classifByQId.get(q.id);
      const subjName = cls ? subjectNameById.get(cls.subjectId) : undefined;
      const optsText = Array.isArray(q.optionsJson)
        ? q.optionsJson
            .slice(0, 5)
            .map((o) => `(${o.key}) ${o.text}`)
            .join(' ')
        : '';
      const prefix = subjName ? `[Disciplina oficial: ${subjName}] ` : '';
      return {
        n: q.questionNumber,
        s: `${prefix}${q.statement ?? ''}${optsText ? `\nAlternativas: ${optsText}` : ''}`.slice(
          0,
          1600,
        ),
        materials: [],
      };
    });

    let batchResult = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        batchResult = await classifier.classifyBatch({
          questions: batchInputs,
          catalog,
        });
        break;
      } catch (err) {
        if (err instanceof ClassifierRateLimitError && attempt < 2) {
          await sleep(err.retryAfterMs ?? 2000 * (attempt + 1));
          continue;
        }
        pausedReason =
          err instanceof Error
            ? err.message
            : 'Falha transitória na classificação — retomada pendente.';
        break;
      }
    }

    if (!batchResult) {
      break;
    }

    batchesProcessed++;
    const itemByNumber = new Map(batchResult.items.map((it) => [it.n, it]));

    for (const q of slice) {
      const item = itemByNumber.get(q.questionNumber);
      const prevInfo = ((q.additionalInfo ?? {}) as Record<string, unknown>) || {};
      if (!item) {
        await db
          .update(examQuestions)
          .set({
            additionalInfo: { ...prevInfo, classificationState: 'RETRY_NEEDED' },
            updatedAt: new Date(),
          })
          .where(eq(examQuestions.id, q.id));
        continue;
      }

      const existingCls = classifByQId.get(q.id);
      const officialSubjectName = existingCls
        ? (subjectNameById.get(existingCls.subjectId) ?? null)
        : null;
      const canonical = item.matched_node_id ? catalogById.get(item.matched_node_id) : undefined;
      const { subjectName, topicSegments } = buildTopicSegments(
        canonical?.fullPath ?? null,
        item.suggested_subject,
        item.suggested_path,
        officialSubjectName,
      );

      // Se a IA não forneceu nenhum assunto específico mas a questão tinha confiança baixa,
      // sinaliza como pendente para retomada em vez de inventar um assunto falso.
      if (topicSegments.length === 0) {
        await db
          .update(examQuestions)
          .set({
            additionalInfo: { ...prevInfo, classificationState: 'RETRY_NEEDED' },
            updatedAt: new Date(),
          })
          .where(eq(examQuestions.id, q.id));
        continue;
      }

      const targetSubject = existingCls
        ? { id: existingCls.subjectId, name: officialSubjectName ?? subjectName }
        : await ensureUserSubject(db, taxonomy, userId, subjectName);

      const topicNodeId = await ensureUserTopicPath(
        db,
        taxonomy,
        userId,
        targetSubject.id,
        topicSegments,
      );

      if (existingCls) {
        await db
          .update(questionClassifications)
          .set({ topicNodeId })
          .where(eq(questionClassifications.id, existingCls.id));
      } else {
        await db
          .insert(questionClassifications)
          .values({
            id: randomUUID(),
            userId,
            examQuestionId: q.id,
            subjectId: targetSubject.id,
            topicNodeId,
            isPrimary: true,
          })
          .onConflictDoNothing();
      }

      await db
        .update(examQuestions)
        .set({
          additionalInfo: {
            ...prevInfo,
            classificationState: topicNodeId ? 'CLASSIFIED' : 'RETRY_NEEDED',
            classificationConfidence: item.confidence,
          },
          updatedAt: new Date(),
        })
        .where(eq(examQuestions.id, q.id));

      if (topicNodeId) newlyClassified++;
    }

    // Checkpoint após cada lote concluído
    await computeAndPersistClassificationProgress(db, userId, examId, 'IN_PROGRESS');
  }

  const finalProgress = await computeAndPersistClassificationProgress(
    db,
    userId,
    examId,
    pausedReason ? 'RETRY_NEEDED' : 'IN_PROGRESS',
  );
  invalidateTenantTaxonomyCache(userId);
  invalidateTenantExamCache(userId, examId);

  return {
    progress: finalProgress,
    batchesProcessed,
    newlyClassified,
    pausedReason,
  };
}

const aiRuleDiscoverySchema = z.object({
  confirmed: z.boolean(),
  pointsPerCorrect: z.number().positive().optional(),
  pointsPerWrong: z.number().max(0).optional(),
  pointsPerBlank: z.number().optional(),
  voidPolicy: z.enum(['EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS']).optional(),
  allowNegativeScore: z.boolean().optional(),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  sourceCitation: z.string().max(240).optional(),
});

/**
 * Decisão 1: quando uma prova salva tem regra oficial ainda não confirmada, consulta o Gemini
 * gratuito apenas com os metadados públicos do concurso (nunca respostas do candidato).
 * Só confirma e aplica quando houver alta confiança + fonte explícita; caso contrário mantém
 * a pontuação oficial pendente sem jamais inventar regra.
 */
export async function discoverOfficialRuleForExam(
  db: AppDatabase,
  userId: string,
  examId: string,
): Promise<RuleDiscoveryResult> {
  const [[examRow], [latestEval]] = await Promise.all([
    db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.userId, userId)))
      .limit(1),
    db
      .select()
      .from(examEvaluations)
      .where(and(eq(examEvaluations.examId, examId), eq(examEvaluations.userId, userId)))
      .orderBy(desc(examEvaluations.evaluatedAt))
      .limit(1),
  ]);

  if (!examRow || !latestEval) {
    return { confirmed: false, status: 'UNCONFIRMED', reason: 'Prova não encontrada.' };
  }

  const prevDetails = ((latestEval.detailsSnapshotJson ?? {}) as Record<string, unknown>) || {};
  if (prevDetails.ruleConfirmed !== false) {
    return { confirmed: true, status: 'CONFIRMED', reason: null };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return {
      confirmed: false,
      status: 'UNCONFIRMED',
      reason: 'Chave Gemini indisponível para confirmar a regra do edital automaticamente.',
    };
  }

  const qRows = await db
    .select()
    .from(examQuestions)
    .where(and(eq(examQuestions.examId, examId), eq(examQuestions.userId, userId)))
    .orderBy(asc(examQuestions.questionNumber));

  const weightsSummary = Array.from(new Set(qRows.map((q) => Number(q.weight)))).join(', ');
  const model = process.env.GEMINI_CLASSIFIER_MODEL?.trim() || DEFAULT_GEMINI_CLASSIFIER_MODEL;

  const prompt = [
    'Voce e um auditor de editais de concursos publicos brasileiros.',
    'Determine a regra OFICIAL de pontuacao desta prova objetiva apenas se voce tiver CERTEZA absoluta com base no edital oficial.',
    'Se nao tiver certeza absoluta, retorne confirmed=false e confidence="LOW". NUNCA chute nem presuma regra generica.',
    `Prova: ${examRow.name}`,
    `Orgao: ${examRow.institution ?? 'Nao informado'}`,
    `Cargo: ${examRow.contestName ?? 'Nao informado'}`,
    `Banca: ${examRow.board ?? 'Nao informada'}`,
    `Ano: ${examRow.examYear ?? 'Nao informado'}`,
    `Modo: ${examRow.evaluationMode} · Total de questoes: ${qRows.length} · Pesos individuais encontrados na capa: [${weightsSummary}]`,
  ].join('\n');

  const res = await callGeminiWithRetry({
    apiKey,
    model,
    operation: 'DISCOVER_OFFICIAL_RULE',
    payload: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            confirmed: { type: 'BOOLEAN' },
            pointsPerCorrect: { type: 'NUMBER' },
            pointsPerWrong: { type: 'NUMBER' },
            pointsPerBlank: { type: 'NUMBER' },
            voidPolicy: {
              type: 'STRING',
              enum: ['EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS'],
            },
            allowNegativeScore: { type: 'BOOLEAN' },
            confidence: { type: 'STRING', enum: ['HIGH', 'MEDIUM', 'LOW'] },
            sourceCitation: { type: 'STRING' },
          },
          required: ['confirmed', 'confidence'],
        },
      },
    },
  });

  if (!res.ok || !res.body) {
    return {
      confirmed: false,
      status: 'UNCONFIRMED',
      reason: 'Não foi possível consultar a regra oficial do edital no momento.',
    };
  }

  let parsed: z.infer<typeof aiRuleDiscoverySchema> | null = null;
  try {
    const text = (res.body.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !('thought' in p && p.thought) && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('');
    const validated = aiRuleDiscoverySchema.safeParse(JSON.parse(text));
    if (validated.success) parsed = validated.data;
  } catch {
    parsed = null;
  }

  const citation = parsed?.sourceCitation?.trim() ?? '';
  if (
    !parsed ||
    !parsed.confirmed ||
    parsed.confidence !== 'HIGH' ||
    !citation ||
    !parsed.voidPolicy ||
    parsed.pointsPerCorrect === undefined
  ) {
    await db
      .update(examEvaluations)
      .set({
        detailsSnapshotJson: {
          ...prevDetails,
          ruleConfirmed: false,
          ruleResolutionStatus: 'UNCONFIRMED',
          rulePendingReason:
            'Regra oficial do edital não confirmada automaticamente. Você pode configurá-la em Regras de pontuação.',
        },
      })
      .where(eq(examEvaluations.id, latestEval.id));
    invalidateTenantExamCache(userId, examId);
    return {
      confirmed: false,
      status: 'UNCONFIRMED',
      reason: 'Regra oficial do edital não confirmada automaticamente.',
    };
  }

  const rule: ScoringRuleConfig = {
    pointsPerCorrect: parsed.pointsPerCorrect,
    pointsPerWrong: parsed.pointsPerWrong ?? 0,
    pointsPerBlank: parsed.pointsPerBlank ?? 0,
    voidPolicy: parsed.voidPolicy as VoidPolicy,
    allowNegativeScore: parsed.allowNegativeScore ?? false,
  };
  validateScoringConfiguration(rule);

  const evaluated = evaluateExamQuestions(
    qRows.map((q) => ({
      id: q.id,
      questionNumber: q.questionNumber,
      questionType: q.questionType as QuestionType,
      answerState: q.answerState as UserAnswerState,
      selectedAnswer: q.selectedAnswer,
      officialAnswer: q.officialAnswer,
      isVoid: q.isVoid,
      voidCustomPoints: q.voidCustomPoints,
      weight: q.weight,
    })),
    rule,
  );

  await db.transaction(async (tx) => {
    await tx
      .update(exams)
      .set({
        pointsPerCorrect: Number(rule.pointsPerCorrect).toFixed(4),
        pointsPerWrong: Number(rule.pointsPerWrong).toFixed(4),
        pointsPerBlank: Number(rule.pointsPerBlank).toFixed(4),
        voidPolicy: rule.voidPolicy,
        allowNegativeScore: rule.allowNegativeScore,
        updatedAt: new Date(),
      })
      .where(and(eq(exams.id, examId), eq(exams.userId, userId)));

    await tx.insert(examEvaluations).values({
      id: randomUUID(),
      userId,
      examId,
      engineVersion: ASSESSMENT_ENGINE_VERSION,
      examVersion: examRow.version,
      triggerReason: 'AI_RULE_CONFIRMED',
      officialAnswersHash: latestEval.officialAnswersHash,
      scoringSnapshotJson: rule,
      summaryJson: evaluated.summary,
      detailsSnapshotJson: {
        ...prevDetails,
        ruleConfirmed: true,
        ruleResolutionStatus: 'CONFIRMED',
        rulePendingReason: null,
        note: `Regra confirmada via edital (${citation}).`,
      },
    });
  });

  invalidateTenantExamCache(userId, examId);
  return { confirmed: true, status: 'CONFIRMED', reason: null };
}
