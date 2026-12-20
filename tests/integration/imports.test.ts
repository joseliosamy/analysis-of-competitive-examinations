import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IMPORT_SCHEMA_VERSION, MASTER_PROMPT_VERSION } from '@/modules/imports/contract';
import { ImportError } from '@/modules/imports/errors';
import { ImportService } from '@/modules/imports/service';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  importBatches,
  questionClassifications,
  users,
} from '@/server/db/schema';

describe('Marco 6 — Importacao JSON, Integracao Taxonomia, Transacoes, Idempotencia e Isolamento', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let importService: ImportService;
  let taxonomyService: TaxonomyService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    importService = new ImportService(dbHandle.db);
    taxonomyService = new TaxonomyService(dbHandle.db);

    const [userA] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Import A', email: 'import-a@example.com' })
      .returning({ id: users.id });
    const [userB] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Import B', email: 'import-b@example.com' })
      .returning({ id: users.id });

    userAId = userA!.id;
    userBId = userB!.id;
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('executa fluxo completo: previa, resolucao de 3 tipos (MATCHED, CREATE_CATEGORY, MAP_EXISTING, LEAVE_UNCLASSIFIED), persistencia e historico', async () => {
    // Prepara taxonomia real do Marco 5 para User A
    const subjPrev = await taxonomyService.createSubject(userAId, {
      name: 'Direito Previdenciário',
    });
    const ben = await taxonomyService.createTopicNode(userAId, {
      subjectId: subjPrev.id,
      parentId: null,
      name: 'Benefícios',
    });
    const salFam = await taxonomyService.createTopicNode(userAId, {
      subjectId: subjPrev.id,
      parentId: ben.id,
      name: 'Salário-família',
    });

    const payload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      prompt_version: MASTER_PROMPT_VERSION,
      exam: {
        title: 'INSS 2025 — Simulado Completo',
        contest: 'INSS 2025',
        board: 'Cebraspe',
        year: 2025,
        taken_at: '2025-10-12',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MIXED',
        expected_question_count: 4,
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: -1,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 1 já existente na taxonomia.',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 2 com ramo novo profundo (será criado explicitamente).',
          official_answer: { status: 'VOID', value: null, notes: 'Anulada pela banca' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos', 'Baixa Renda'],
          },
        },
        {
          question_number: 3,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 3 mapeada para categoria existente.',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
            { key: 'C', text: 'C' },
          ],
          official_answer: { status: 'MISSING', value: null },
          classification: {
            subject: 'Previdenciário (Alias)',
            topic_path: ['Benefício Família'],
          },
        },
        {
          question_number: 4,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 4 deixada sem classificação.',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
          classification: {
            subject: 'Matéria Desconhecida',
            topic_path: ['Tópico X'],
          },
        },
      ],
    };

    const preview = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(payload),
      inputMethod: 'FILE_UPLOAD',
      fileName: 'inss-2025.json',
    });

    expect(preview.previewBatchId).toBeTruthy();
    expect(preview.blockingErrorCount).toBe(0);
    expect(preview.unknownCategories).toHaveLength(3);
    expect(preview.summary.voidQuestionsCount).toBe(1);
    expect(preview.summary.missingOfficialAnswerCount).toBe(1);

    // Tentativa de confirmar sem resolver categorias desconhecidas deve falhar (422)
    await expect(
      importService.commitImport(userAId, {
        previewBatchId: preview.previewBatchId!,
        categoryResolutions: {},
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
    ).rejects.toMatchObject({ code: 'UNRESOLVED_CATEGORIES', statusCode: 422 });

    // Resolve cada categoria desconhecida explicitamente
    const resolutions: Record<
      string,
      | { action: 'CREATE_CATEGORY' }
      | { action: 'MAP_EXISTING'; subjectId: string; topicNodeId: string | null }
      | { action: 'LEAVE_UNCLASSIFIED' }
    > = {};

    for (const group of preview.unknownCategories) {
      if (group.rawSubject === 'Direito Previdenciário') {
        resolutions[group.pathKey] = { action: 'CREATE_CATEGORY' };
      } else if (group.rawSubject === 'Previdenciário (Alias)') {
        resolutions[group.pathKey] = {
          action: 'MAP_EXISTING',
          subjectId: subjPrev.id,
          topicNodeId: salFam.id,
        };
      } else {
        resolutions[group.pathKey] = { action: 'LEAVE_UNCLASSIFIED' };
      }
    }

    const commit = await importService.commitImport(userAId, {
      previewBatchId: preview.previewBatchId!,
      categoryResolutions: resolutions,
      allowWarnings: true,
      overrideDuplicateHash: false,
    });

    expect(commit.importedQuestionsCount).toBe(4);
    expect(commit.classifiedQuestionsCount).toBe(3);
    expect(commit.unclassifiedQuestionsCount).toBe(1);
    expect(commit.createdCategoriesCount).toBe(2); // Requisitos + Baixa Renda

    // Verifica persistencia real e preservacao de UUIDs da taxonomia
    const savedQuestions = await dbHandle.db
      .select()
      .from(examQuestions)
      .where(eq(examQuestions.examId, commit.examId));
    expect(savedQuestions).toHaveLength(4);
    expect(savedQuestions.every((q) => q.dataSource === 'JSON_IMPORT')).toBe(true);
    expect(savedQuestions.find((q) => q.questionNumber === 2)?.isVoid).toBe(true);
    expect(savedQuestions.find((q) => q.questionNumber === 3)?.needsReview).toBe(true);

    const savedClassifs = await dbHandle.db
      .select()
      .from(questionClassifications)
      .where(eq(questionClassifications.userId, userAId));
    expect(savedClassifs).toHaveLength(3);
    // Q1 preservou exatamente o UUID original de Salario-familia
    const q1 = savedQuestions.find((q) => q.questionNumber === 1)!;
    const q1Classif = savedClassifs.find((c) => c.examQuestionId === q1.id)!;
    expect(q1Classif.subjectId).toBe(subjPrev.id);
    expect(q1Classif.topicNodeId).toBe(salFam.id);

    // Verifica historico e relatorio detalhado
    const history = await importService.listHistory(userAId, 10);
    expect(history.some((h) => h.id === commit.batchId && h.status === 'COMMITTED')).toBe(true);

    const detail = await importService.getBatchDetail(userAId, commit.batchId);
    expect(detail.items).toHaveLength(4);
    expect(detail.items.find((i) => i.questionNumber === 2)?.resolutionAction).toBe('CREATED_NEW');
    expect(detail.items.find((i) => i.questionNumber === 3)?.resolutionAction).toBe(
      'MAPPED_EXISTING',
    );
    expect(detail.items.find((i) => i.questionNumber === 4)?.resolutionAction).toBe('UNCLASSIFIED');

    // Reenvio do mesmo JSON detecta duplicidade exata por SHA-256
    const secondPreview = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(payload),
      inputMethod: 'DIRECT_PASTE',
    });
    expect(secondPreview.duplicateNotice?.type).toBe('EXACT_HASH');

    await expect(
      importService.commitImport(userAId, {
        previewBatchId: secondPreview.previewBatchId!,
        categoryResolutions: {
          [secondPreview.unknownCategories.find((g) => g.rawSubject === 'Previdenciário (Alias)')!
            .pathKey]: { action: 'LEAVE_UNCLASSIFIED' },
          [secondPreview.unknownCategories.find((g) => g.rawSubject === 'Matéria Desconhecida')!
            .pathKey]: { action: 'LEAVE_UNCLASSIFIED' },
        },
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_CONFIRMATION_REQUIRED', statusCode: 409 });

    // Cancelar segunda previa funciona e impede commit posterior
    const cancelled = await importService.cancelImport(userAId, secondPreview.previewBatchId!);
    expect(cancelled.status).toBe('CANCELLED');

    await expect(
      importService.commitImport(userAId, {
        previewBatchId: secondPreview.previewBatchId!,
        categoryResolutions: {},
        allowWarnings: true,
        overrideDuplicateHash: true,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 });
  });

  it('garante idempotencia em confirmacoes concorrentes (duplo clique) e rollback atomico em falha', async () => {
    const uniquePayload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Idempotencia',
        taken_at: '2025-11-01',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'TRUE_FALSE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão única de idempotência.',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
        },
      ],
    };

    const preview = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(uniquePayload),
      inputMethod: 'DIRECT_PASTE',
    });

    // Dispara duas confirmacoes concorrentes para o mesmo previewBatchId
    const [r1, r2] = await Promise.allSettled([
      importService.commitImport(userAId, {
        previewBatchId: preview.previewBatchId!,
        categoryResolutions: {},
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
      importService.commitImport(userAId, {
        previewBatchId: preview.previewBatchId!,
        categoryResolutions: {},
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Simula falha transacional no meio da gravacao -> zero registros parciais
    const rollbackPayload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Rollback Atomico',
        taken_at: '2025-12-01',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'TRUE_FALSE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão que não deve ficar órfã.',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
        },
      ],
    };

    const rollbackPreview = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(rollbackPayload),
      inputMethod: 'DIRECT_PASTE',
    });

    await expect(
      importService.commitImport(
        userAId,
        {
          previewBatchId: rollbackPreview.previewBatchId!,
          categoryResolutions: {},
          allowWarnings: true,
          overrideDuplicateHash: false,
        },
        {
          beforeFinalCommit: () => {
            throw new Error('Simulated DB crash mid-transaction');
          },
        },
      ),
    ).rejects.toBeInstanceOf(ImportError);

    // Confirma que a prova NAO foi gravada e o lote foi marcado como FAILED
    const orphanExams = await dbHandle.db
      .select()
      .from(exams)
      .where(eq(exams.name, 'Prova Rollback Atomico'));
    expect(orphanExams).toHaveLength(0);

    const [failedBatch] = await dbHandle.db
      .select({ status: importBatches.status })
      .from(importBatches)
      .where(eq(importBatches.id, rollbackPreview.previewBatchId!));
    expect(failedBatch?.status).toBe('FAILED');
  });

  it('garante isolamento estrito multi-tenant entre Usuario A e Usuario B (anti-IDOR)', async () => {
    const payload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Privada Usuario A',
        taken_at: '2025-09-10',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'TRUE_FALSE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão privada.',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
        },
      ],
    };

    const previewA = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(payload),
      inputMethod: 'DIRECT_PASTE',
    });

    // Usuario B nao pode ver, cancelar nem confirmar o lote de Usuario A
    await expect(
      importService.getBatchDetail(userBId, previewA.previewBatchId!),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    await expect(
      importService.cancelImport(userBId, previewA.previewBatchId!),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    await expect(
      importService.commitImport(userBId, {
        previewBatchId: previewA.previewBatchId!,
        categoryResolutions: {},
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    // Usuario B nao pode mapear uma materia de Usuario A na propria importacao
    const subjA = await taxonomyService.createSubject(userAId, { name: 'Matéria Exclusiva A' });
    const previewB = await importService.previewImport(userBId, {
      rawJsonText: JSON.stringify({
        ...payload,
        exam: { ...payload.exam, title: 'Tentativa Cross-Tenant B' },
        questions: [
          {
            ...payload.questions[0],
            classification: { subject: 'Desconhecida B', topic_path: [] },
          },
        ],
      }),
      inputMethod: 'DIRECT_PASTE',
    });

    await expect(
      importService.commitImport(userBId, {
        previewBatchId: previewB.previewBatchId!,
        categoryResolutions: {
          [previewB.unknownCategories[0]!.pathKey]: {
            action: 'MAP_EXISTING',
            subjectId: subjA.id,
            topicNodeId: null,
          },
        },
        allowWarnings: true,
        overrideDuplicateHash: false,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 422 });
  });
});
