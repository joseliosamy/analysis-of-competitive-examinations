import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlatformQuestionsAnalyticsService } from '@/modules/analytics/platform-questions-service';
import { AnalyticsService } from '@/modules/analytics/service';
import {
  CommunityDomainError,
  QuestionCommunityService,
} from '@/modules/questions/community-service';
import { buildQuestionFingerprint } from '@/modules/questions/fingerprint';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  integrationLimitsConfig,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  studyFolders,
  studyNotebookItems,
  studyNotebooks,
  userQuestionStates,
  users,
} from '@/server/db/schema';

describe('Separação /desempenho, Comentários Públicos (+Votos/Ranking) e Comentário IA Compartilhado', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let analyticsService: AnalyticsService;
  let platformService: PlatformQuestionsAnalyticsService;
  let communityService: QuestionCommunityService;

  let userAId: string;
  let userBId: string;
  let exam1Id: string;
  let exam2Id: string;
  let folderAId: string;
  let notebookAId: string;
  let qUserAId: string;
  let qUserBCopyId: string;

  const sharedStem = 'Assinale a alternativa correta sobre o princípio da impessoalidade na CF/88.';

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    analyticsService = new AnalyticsService(handle.db);
    platformService = new PlatformQuestionsAnalyticsService(handle.db);
    communityService = new QuestionCommunityService(handle.db);

    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'Maria Silva', email: 'maria-privado@example.com', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'João Souza', email: 'joao-privado@example.com', role: 'USER' })
      .returning();
    userAId = uA!.id;
    userBId = uB!.id;

    // 2 provas corrigidas para userA
    const [e1] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'IBGE — Recenseador (2010)',
        board: 'CESGRANRIO',
        examYear: 2010,
        takenAt: '2010-05-10',
        status: 'CORRECTED',
      })
      .returning();
    const [e2] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'INSS — Técnico (2016)',
        board: 'CEBRASPE',
        examYear: 2016,
        takenAt: '2016-05-15',
        status: 'CORRECTED',
      })
      .returning();
    exam1Id = e1!.id;
    exam2Id = e2!.id;

    // Questoes nas provas (userA): exam1 -> 1 acerto; exam2 -> 1 erro
    await handle.db.insert(examQuestions).values([
      {
        userId: userAId,
        examId: exam1Id,
        questionNumber: 1,
        questionType: 'MULTIPLE_CHOICE',
        statement: 'Questao IBGE 1',
        optionsJson: [
          { key: 'A', text: 'Op A' },
          { key: 'B', text: 'Op B' },
        ],
        answerState: 'ANSWERED',
        selectedAnswer: 'A',
        officialAnswer: 'A',
        isVoid: false,
      },
      {
        userId: userAId,
        examId: exam2Id,
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        statement: 'Item INSS 1',
        answerState: 'ANSWERED',
        selectedAnswer: 'FALSE',
        officialAnswer: 'TRUE',
        isVoid: false,
      },
    ]);

    // Copia da mesma questao em 2 tenants diferentes (mesmo fingerprint!)
    const [qA] = await handle.db
      .insert(qbQuestions)
      .values({
        userId: userAId,
        questionType: 'SINGLE_CHOICE',
        statement: sharedStem,
        optionsJson: [
          ['A', 'Veda promoção pessoal.'],
          ['B', 'Permite autopromoção.'],
        ],
        complementaryJson: { subjectName: 'Direito Administrativo', topicPath: 'Princípios' },
        board: 'FGV',
        examYear: 2025,
        contentHash: 'shared-fp-a',
      })
      .returning();
    const [qB] = await handle.db
      .insert(qbQuestions)
      .values({
        userId: userBId,
        questionType: 'SINGLE_CHOICE',
        statement: '  assinale a alternativa correta sobre o principio da impessoalidade na cf/88. ',
        optionsJson: [
          ['A', 'Veda promoção pessoal.'],
          ['B', 'Permite autopromoção.'],
        ],
        board: 'fgv',
        examYear: 2025,
        contentHash: 'shared-fp-b',
      })
      .returning();
    qUserAId = qA!.id;
    qUserBCopyId = qB!.id;

    const [ak] = await handle.db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: exam1Id,
        versionType: 'FINAL',
        label: 'Definitivo',
        isCurrent: true,
      })
      .returning();
    await handle.db.insert(qbQuestionOccurrences).values({
      userId: userAId,
      questionId: qUserAId,
      examId: exam1Id,
      questionNumber: 1,
    });
    await handle.db.insert(qbAnswerKeyItems).values({
      answerKeyVersionId: ak!.id,
      questionId: qUserAId,
      acceptedAnswerJson: { value: 'A' },
      isVoid: false,
    });

    // Pasta + caderno + resolucao de plataforma para userA (3 tentativas, 2 acertos em historico de estado)
    const [folder] = await handle.db
      .insert(studyFolders)
      .values({ tenantId: userAId, userId: userAId, name: 'Direito Adm' })
      .returning();
    folderAId = folder!.id;
    const [nb] = await handle.db
      .insert(studyNotebooks)
      .values({
        tenantId: userAId,
        userId: userAId,
        folderId: folderAId,
        name: 'Caderno Princípios',
        totalQuestions: 1,
      })
      .returning();
    notebookAId = nb!.id;
    await handle.db.insert(studyNotebookItems).values({
      notebookId: notebookAId,
      questionId: qUserAId,
      position: 0,
    });
    await handle.db.insert(userQuestionStates).values({
      tenantId: userAId,
      userId: userAId,
      questionId: qUserAId,
      isFavorite: true,
      attemptsCount: 3,
      correctCount: 2,
      lastAnswer: 'A',
      lastIsCorrect: true,
    });

    await handle.db.insert(integrationLimitsConfig).values({
      id: 'default',
      geminiDailyRequestLimit: 100,
      geminiDailyTokenLimit: 100_000,
      geminiCircuitBreakerPct: 90,
      geminiCircuitBreakerEnabled: true,
    });
  });

  afterAll(async () => {
    await handle.close();
  });

  it('separa estatísticas de Provas Corrigidas e Questões da Plataforma + filtro individual por prova', async () => {
    // 1. Todas as provas corrigidas de userA (sem misturar cadernos)
    const allExams = await analyticsService.getDashboardAnalytics(userAId, {});
    expect(allExams.overview.totalExamsCount).toBe(2);
    expect(allExams.overview.totalQuestions).toBe(2);
    expect(allExams.overview.correctCount).toBe(1);
    expect(allExams.overview.incorrectCount).toBe(1);

    // 2. Filtro individual por prova (exam1 = 1 acerto, 0 erros)
    const onlyExam1 = await analyticsService.getDashboardAnalytics(userAId, { examId: exam1Id });
    expect(onlyExam1.overview.totalExamsCount).toBe(1);
    expect(onlyExam1.overview.correctCount).toBe(1);
    expect(onlyExam1.overview.incorrectCount).toBe(0);

    // 3. Questoes da Plataforma de userA (exclusivamente user_question_states)
    const platA = await platformService.getAnalytics(userAId, {
      period: 'all',
      folderId: folderAId,
      notebookId: notebookAId,
    });
    expect(platA.overview.totalResolved).toBe(1);
    expect(platA.overview.totalAttempts).toBe(3);
    expect(platA.overview.correctCount).toBe(1);
    expect(platA.overview.incorrectCount).toBe(0);
    expect(platA.overview.favoritesCount).toBe(1);
    expect(platA.overview.accuracyPct).toBe(100);
    expect(platA.subjects[0]?.subjectName).toBe('Direito Administrativo');

    // 4. Isolamento estrito de tenant: userB nao enxerga nada de userA
    const platB = await platformService.getAnalytics(userBId, { period: 'all' });
    expect(platB.overview.totalResolved).toBe(0);
    expect(platB.overview.accuracyPct).toBeNull(); // BR-008
  });

  it('comentários públicos funcionam cross-tenant por fingerprint, ocultam dados privados e rankeiam votos', async () => {
    const fpA = buildQuestionFingerprint({ stem: sharedStem, board: 'FGV', year: 2025 });
    const fpB = buildQuestionFingerprint({
      stem: '  assinale a alternativa correta sobre o principio da impessoalidade na cf/88. ',
      board: 'fgv',
      year: 2025,
    });
    expect(fpA).toBe(fpB);

    // User A cria comentario 1
    const c1 = await communityService.createComment(
      { userId: userAId, role: 'USER' },
      qUserAId,
      'Art. 37, §1º da CF proíbe promoção pessoal na publicidade estatal.',
    );
    // User B cria comentario 2 na copia dele da mesma questao
    const c2 = await communityService.createComment(
      { userId: userBId, role: 'USER' },
      qUserBCopyId,
      'Dica rápida: lembre do LIMPE!',
    );

    // User B lista comentarios na copia dele -> ve ambos, sem email/authorUserId/tenantId
    const listB = await communityService.listComments({ userId: userBId, role: 'USER' }, qUserBCopyId, {
      sort: 'top',
    });
    expect(listB).toHaveLength(2);
    for (const item of listB) {
      const rec = item as unknown as Record<string, unknown>;
      expect('email' in rec).toBe(false);
      expect('authorUserId' in rec).toBe(false);
      expect('tenantId' in rec).toBe(false);
    }

    // Votos atomicos: upvote -> toggle (remove) -> downvote -> inverte para upvote
    const v1 = await communityService.voteComment({ userId: userBId, role: 'USER' }, c1.id, 1);
    expect(v1.upvotesCount).toBe(1);
    expect(v1.downvotesCount).toBe(0);
    expect(v1.score).toBe(1);
    expect(v1.userVote).toBe(1);

    const v2 = await communityService.voteComment({ userId: userBId, role: 'USER' }, c1.id, 1);
    expect(v2.upvotesCount).toBe(0);
    expect(v2.score).toBe(0);
    expect(v2.userVote).toBe(0);

    const v3 = await communityService.voteComment({ userId: userBId, role: 'USER' }, c1.id, -1);
    expect(v3.downvotesCount).toBe(1);
    expect(v3.score).toBe(-1);
    expect(v3.userVote).toBe(-1);

    const v4 = await communityService.voteComment({ userId: userBId, role: 'USER' }, c1.id, 1);
    expect(v4.upvotesCount).toBe(1);
    expect(v4.downvotesCount).toBe(0);
    expect(v4.score).toBe(1);
    expect(v4.userVote).toBe(1);

    // User A tambem da upvote em c1 -> score 2, aparece primeiro em sort=top
    await communityService.voteComment({ userId: userAId, role: 'USER' }, c1.id, 1);
    const ranked = await communityService.listComments({ userId: userBId, role: 'USER' }, qUserBCopyId, {
      sort: 'top',
    });
    expect(ranked[0]?.id).toBe(c1.id);
    expect(ranked[0]?.score).toBe(2);
    expect(ranked[1]?.id).toBe(c2.id);

    // Autorizacao: userB nao pode editar nem excluir comentario de userA
    await expect(
      communityService.updateComment({ userId: userBId, role: 'USER' }, qUserBCopyId, c1.id, 'Hackeado!'),
    ).rejects.toBeInstanceOf(CommunityDomainError);
    await expect(
      communityService.deleteComment({ userId: userBId, role: 'USER' }, qUserBCopyId, c1.id),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    // Autor consegue editar e excluir
    const edited = await communityService.updateComment(
      { userId: userAId, role: 'USER' },
      qUserAId,
      c1.id,
      'Art. 37, §1º da CF/88 proíbe expressamente promoção pessoal.',
    );
    expect(edited.content).toContain('expressamente');
    await communityService.deleteComment({ userId: userAId, role: 'USER' }, qUserAId, c1.id);
    const afterDel = await communityService.listComments({ userId: userBId, role: 'USER' }, qUserBCopyId);
    expect(afterDel).toHaveLength(1);
  });

  it('comentário IA é compartilhado globalmente por fingerprint com 0 chamadas extras ao Gemini', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Explicação compartilhada: a impessoalidade veda promoção pessoal.' }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 35 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    // User A gera pela primeira vez (1 chamada ao Gemini)
    const first = await communityService.getOrGenerateSharedAiCommentary(qUserAId, {
      apiKey: 'fake-key',
      model: 'gemini-2.5-flash-lite',
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(first.cached).toBe(false);
    expect(first.commentary).toContain('impessoalidade veda promoção pessoal');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // User B (outra copia da questao com mesmo fingerprint!) recebe direto do banco com 0 chamadas ao Gemini
    const second = await communityService.getOrGenerateSharedAiCommentary(qUserBCopyId, {
      apiKey: 'fake-key',
      model: 'gemini-2.5-flash-lite',
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(second.cached).toBe(true);
    expect(second.commentary).toBe(first.commentary);
    expect(second.modelUsed).toBe('gemini-2.5-flash-lite');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
