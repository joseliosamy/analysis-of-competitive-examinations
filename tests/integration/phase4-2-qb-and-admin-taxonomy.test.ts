import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QuestionBankService } from '@/modules/question-bank/service';
import { AdminTaxonomySuggestionsService } from '@/modules/taxonomy/admin-suggestions.service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  auditEvents,
  canonicalSubjects,
  canonicalTopicNodes,
  examQuestions,
  exams,
  processingJobs,
  qbQuestions,
  taxonomySuggestions,
  users,
} from '@/server/db/schema';
import {
  loadCanonicalTaxonomyCatalog,
  seedCanonicalTaxonomy,
} from '@/server/db/seeds/canonical-taxonomy';
import { backfillQbFromExams } from '../../scripts/backfill-qb-from-exams';

describe('Fase 4.2 (Integração PGlite) — Escala SQL em qb_* e Taxonomia IA no /admin', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let adminId: string;
  let userAId: string;
  let userBId: string;
  let examId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [admin] = await handle.db
      .insert(users)
      .values({ name: 'Admin QA', email: 'admin-42@example.com', role: 'ADMIN' })
      .returning();
    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'User A', email: 'ua-42@example.com', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'User B', email: 'ub-42@example.com', role: 'USER' })
      .returning();
    adminId = admin!.id;
    userAId = uA!.id;
    userBId = uB!.id;

    await seedCanonicalTaxonomy(handle.db);

    const [e] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'Prova Legada Backfill',
        board: 'FGV',
        institution: 'SEFAZ-RJ',
        contestName: 'APO 2023',
        examYear: 2023,
        takenAt: '2023-08-27',
        evaluationMode: 'MULTIPLE_CHOICE',
      })
      .returning();
    examId = e!.id;

    await handle.db.insert(examQuestions).values([
      {
        userId: userAId,
        examId,
        questionNumber: 1,
        questionType: 'MULTIPLE_CHOICE',
        statement: 'Questão um sobre orçamento público federal e receita tributária.',
        officialAnswer: 'A',
        answerState: 'MISSING',
        isVoid: false,
      },
      {
        userId: userAId,
        examId,
        questionNumber: 2,
        questionType: 'MULTIPLE_CHOICE',
        statement: 'Questão dois sobre contabilidade societária e balanço patrimonial.',
        officialAnswer: 'B',
        answerState: 'MISSING',
        isVoid: false,
      },
      {
        userId: userAId,
        examId,
        questionNumber: 3,
        questionType: 'MULTIPLE_CHOICE',
        statement: 'Questão três sobre direito administrativo e atos vinculados.',
        officialAnswer: 'C',
        answerState: 'MISSING',
        isVoid: false,
      },
    ]);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('backfillQbFromExams e idempotente e QuestionBankService pagina/filtra em SQL com isolamento por usuario', async () => {
    const bf1 = await backfillQbFromExams(handle.db);
    expect(bf1.questionsInserted).toBe(3);

    const bf2 = await backfillQbFromExams(handle.db);
    expect(bf2.questionsInserted).toBe(0);
    expect((await handle.db.select().from(qbQuestions)).length).toBe(3);

    const qbService = new QuestionBankService(handle.db);
    const page1 = await qbService.listQuestions(userAId, {
      board: 'FGV',
      year: 2023,
      page: 1,
      pageSize: 2,
    });
    expect(page1.totalCount).toBe(3);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(2);
    expect(page1.items[0]?.sourceCitation).toContain('FGV');

    const page2 = await qbService.listQuestions(userAId, {
      board: 'FGV',
      year: 2023,
      page: 2,
      pageSize: 2,
    });
    expect(page2.items).toHaveLength(1);

    // Busca textual no PostgreSQL
    const searched = await qbService.listQuestions(userAId, { q: 'orçamento' });
    expect(searched.totalCount).toBe(1);

    // Resposta de User A nao afeta User B (isolamento de user_question_responses)
    const targetKey = page1.items[0]!.questionKey;
    const ansRes = await qbService.submitAnswer(userAId, {
      questionKey: targetKey,
      answerState: 'ANSWERED',
      selectedAnswer: 'A',
    });
    expect(ansRes.outcome).toBe('CORRECT');
    expect(ansRes.userStats.correctCount).toBe(1);

    const listB = await qbService.listQuestions(userBId, { status: 'UNRESOLVED' });
    expect(listB.totalCount).toBe(3);
    expect(listB.userStats.resolvedCount).toBe(0);
  });

  it('admin approve (idempotente), merge e reject gravam trilha em audit_events', async () => {
    const [job] = await handle.db
      .insert(processingJobs)
      .values({
        userId: userAId,
        status: 'READY_FOR_REVIEW',
        answerInputMode: 'MANUAL',
      })
      .returning();

    const [sApprove, sMerge, sReject] = await handle.db
      .insert(taxonomySuggestions)
      .values([
        {
          jobId: job!.id,
          questionNumber: 1,
          suggestedSubject: 'Finanças Públicas Novas',
          suggestedPathJson: ['Orçamento Base Zero'],
          confidence: 'MEDIUM',
          status: 'PENDING',
        },
        {
          jobId: job!.id,
          questionNumber: 2,
          suggestedSubject: 'Direito Administrativo',
          suggestedPathJson: ['Sinônimo para Mesclar'],
          confidence: 'LOW',
          status: 'PENDING',
        },
        {
          jobId: job!.id,
          questionNumber: 3,
          suggestedSubject: 'Assunto Inconsistente',
          suggestedPathJson: ['Ruído'],
          confidence: 'LOW',
          status: 'PENDING',
        },
      ])
      .returning();

    const adminSvc = new AdminTaxonomySuggestionsService(handle.db);
    const listed = await adminSvc.list({ status: 'PENDING' });
    expect(listed.pendingCount).toBe(3);

    // 1. Approve cria materia/no canonico sem duplicar mesmo se chamado novamente
    const approve1 = await adminSvc.approve(adminId, sApprove!.id);
    expect(approve1.canonicalNodeId).not.toBeNull();
    const subjectsAfter1 = await handle.db.select().from(canonicalSubjects);
    const nodesAfter1 = await handle.db.select().from(canonicalTopicNodes);

    await adminSvc.approve(adminId, sApprove!.id);
    expect((await handle.db.select().from(canonicalSubjects)).length).toBe(subjectsAfter1.length);
    expect((await handle.db.select().from(canonicalTopicNodes)).length).toBe(nodesAfter1.length);

    // 2. Merge vincula a no canonico existente
    const catalog = await loadCanonicalTaxonomyCatalog(handle.db);
    const targetNodeId = catalog[0]!.id;
    const mergeRes = await adminSvc.merge(adminId, sMerge!.id, targetNodeId);
    expect(mergeRes.suggestion.status).toBe('MERGED');
    expect(mergeRes.suggestion.targetCanonicalNodeId).toBe(targetNodeId);

    // 3. Reject registra motivo
    const rejectRes = await adminSvc.reject(adminId, sReject!.id, 'Categoria fora do edital');
    expect(rejectRes.suggestion.status).toBe('REJECTED');
    expect(rejectRes.suggestion.rejectionReason).toBe('Categoria fora do edital');

    // Confirma trilha de auditoria em audit_events
    const audits = await handle.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, adminId));
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('TAXONOMY_SUGGESTION_APPROVED');
    expect(actions).toContain('TAXONOMY_SUGGESTION_MERGED');
    expect(actions).toContain('TAXONOMY_SUGGESTION_REJECTED');
  });
});
