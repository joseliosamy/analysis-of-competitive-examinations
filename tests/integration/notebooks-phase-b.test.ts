import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotebookDomainError, StudyNotebooksService } from '@/modules/notebooks/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  exams,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  users,
} from '@/server/db/schema';

describe('Fase B — Pastas, Cadernos, Mover, Lixeira, Restauração, Exclusão Definitiva e Desempenho', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let service: StudyNotebooksService;
  let userAId: string;
  let userBId: string;
  const questionIds: string[] = [];

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    service = new StudyNotebooksService(handle.db);

    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'User A', email: 'phase-b-a@example.com', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'User B', email: 'phase-b-b@example.com', role: 'USER' })
      .returning();
    userAId = uA!.id;
    userBId = uB!.id;

    const [exam] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'Prova Fase B',
        board: 'FGV',
        examYear: 2025,
        takenAt: '2025-05-01',
      })
      .returning();

    const [ak] = await handle.db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: exam!.id,
        versionType: 'FINAL',
        label: 'Definitivo',
        isCurrent: true,
      })
      .returning();

    for (let i = 1; i <= 4; i += 1) {
      const [qb] = await handle.db
        .insert(qbQuestions)
        .values({
          userId: userAId,
          questionType: 'SINGLE_CHOICE',
          statement: `Questao teste fase B numero ${i}`,
          board: 'FGV',
          institution: 'OrgaoFaseB',
          examYear: 2025,
          contentHash: `phase-b-hash-${i}`,
        })
        .returning({ id: qbQuestions.id });
      await handle.db.insert(qbQuestionOccurrences).values({
        userId: userAId,
        questionId: qb!.id,
        examId: exam!.id,
        questionNumber: i,
      });
      await handle.db.insert(qbAnswerKeyItems).values({
        answerKeyVersionId: ak!.id,
        questionId: qb!.id,
        acceptedAnswerJson: { value: 'A' },
        isVoid: false,
      });
      questionIds.push(qb!.id);
    }

    // Marca 3 resolvidas para o User A (2 certas, 1 errada)
    await service.upsertUserQuestionState(
      { tenantId: userAId, userId: userAId },
      questionIds[0]!,
      { attemptsCount: 1, correctCount: 1, lastAnswer: 'A', lastIsCorrect: true },
    );
    await service.upsertUserQuestionState(
      { tenantId: userAId, userId: userAId },
      questionIds[1]!,
      { attemptsCount: 1, correctCount: 1, lastAnswer: 'A', lastIsCorrect: true },
    );
    await service.upsertUserQuestionState(
      { tenantId: userAId, userId: userAId },
      questionIds[2]!,
      { attemptsCount: 1, correctCount: 0, lastAnswer: 'B', lastIsCorrect: false },
    );
  });

  afterAll(async () => {
    await handle.close();
  });

  it('cobre criar, renomear, mover caderno entre pastas, soft-delete, restaurar e exclusão definitiva', async () => {
    const ctxA = { tenantId: userAId, userId: userAId };
    const ctxB = { tenantId: userBId, userId: userBId };

    const folder1 = await service.createFolder(ctxA, { name: 'Direito Adm', icon: 'blue' });
    const folder2 = await service.createFolder(ctxA, { name: 'Português', icon: 'emerald' });

    const renamed = await service.updateFolder(ctxA, folder1.id, {
      name: 'Direito Administrativo',
      icon: 'amber',
    });
    expect(renamed.name).toBe('Direito Administrativo');
    expect(renamed.icon).toBe('amber');

    const created = await service.createNotebooksFromFilters(ctxA, {
      folderId: folder1.id,
      name: 'Caderno FGV',
      filters: { organs: { include: ['OrgaoFaseB'], exclude: [] } },
    });
    const nb = created.notebooks[0]!;
    expect(nb.totalQuestions).toBe(4);

    // Progresso real carregado via SQL
    const withProgress = await service.listNotebooksWithProgress(ctxA, { folderId: folder1.id });
    expect(withProgress[0]?.solvedCount).toBe(3);

    // Desempenho sob demanda da pasta (2 certas / 3 resolvidas = 66.67%)
    const perf = await service.getFolderPerformance(ctxA, folder1.id);
    expect(perf.totalQuestions).toBe(4);
    expect(perf.solvedCount).toBe(3);
    expect(perf.correctCount).toBe(2);
    expect(perf.incorrectCount).toBe(1);
    expect(perf.accuracyPct).toBeCloseTo(66.67, 1);

    // Isolamento: User B nao consegue ler desempenho nem restaurar/excluir
    await expect(service.getFolderPerformance(ctxB, folder1.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );

    // Move caderno para pasta 2
    const moved = await service.updateNotebook(ctxA, nb.id, { folderId: folder2.id });
    expect(moved.folderId).toBe(folder2.id);
    expect(await service.listNotebooks(ctxA, { folderId: folder1.id })).toHaveLength(0);
    expect(await service.listNotebooks(ctxA, { folderId: folder2.id })).toHaveLength(1);

    // Soft-delete da pasta 2 leva o caderno para a lixeira junto
    await service.softDeleteFolder(ctxA, folder2.id);
    expect(await service.getTrashCount(ctxA)).toBe(2);
    const trash = await service.listTrashSummary(ctxA);
    expect(trash.folders.map((f) => f.id)).toContain(folder2.id);
    expect(trash.notebooks.map((n) => n.id)).toContain(nb.id);

    // User B nao consegue restaurar nem excluir definitivamente pasta/caderno de A
    await expect(service.restoreFolder(ctxB, folder2.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );
    await expect(service.permanentlyDeleteNotebook(ctxB, nb.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );

    // Restaura pasta 2 -> caderno tambem volta
    await service.restoreFolder(ctxA, folder2.id);
    expect(await service.getTrashCount(ctxA)).toBe(0);
    expect(await service.listNotebooks(ctxA, { folderId: folder2.id })).toHaveLength(1);

    // Soft-delete + exclusao definitiva do caderno
    await service.softDeleteNotebook(ctxA, nb.id);
    expect(await service.getTrashCount(ctxA)).toBe(1);
    await service.permanentlyDeleteNotebook(ctxA, nb.id);
    expect(await service.getTrashCount(ctxA)).toBe(0);
    await expect(service.getNotebookById(ctxA, nb.id)).rejects.toBeInstanceOf(NotebookDomainError);

    // Exclusao definitiva da pasta 1
    await service.permanentlyDeleteFolder(ctxA, folder1.id);
    await expect(service.getFolderById(ctxA, folder1.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );
  });
});
