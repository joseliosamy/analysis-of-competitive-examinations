import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  findReusableExamBySha256,
  persistExamSourceToQb,
  sha256Hex,
} from '@/modules/processing/qb-persistence';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  exams,
  qbAnswerKeyItems,
  qbMaterials,
  qbQuestionMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  users,
} from '@/server/db/schema';

describe('Bulk persistExamSourceToQb (120 questões sem N+1)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'Bulk Tester', email: 'bulk-qb@example.com', role: 'USER' })
      .returning();
    userId = u!.id;
  });

  afterAll(async () => {
    await handle.close();
  });

  it('persiste 120 questões, materiais, vínculos, ocorrências e gabarito em lote mantendo integridade e reuso', async () => {
    const [exam] = await handle.db
      .insert(exams)
      .values({
        userId,
        name: 'INSS (2016)',
        board: 'CESPE / CEBRASPE',
        contestName: 'INSS 2016',
        takenAt: '2016-05-15',
      })
      .returning();

    const sha = sha256Hex('inss-2016-bulk-120');
    const questions = Array.from({ length: 120 }, (_, i) => {
      const n = i + 1;
      const isVoid = n === 49;
      return {
        n,
        questionType: 'TRUE_FALSE',
        statement: `Enunciado completo do item ${n} da prova do INSS 2016.`,
        materialRefs: n <= 20 ? ['M001'] : n <= 40 ? ['M002', 'M002'] : [],
        pages: [Math.ceil(n / 10)],
        officialStatus: isVoid ? ('VOID' as const) : ('FINAL' as const),
        officialValue: isVoid ? null : n % 2 === 0 ? 'TRUE' : 'FALSE',
      };
    });

    const { answerKeyVersionId } = await persistExamSourceToQb(handle.db, {
      userId,
      examId: exam!.id,
      examTitle: 'INSS (2016)',
      board: 'CESPE / CEBRASPE',
      institution: 'INSS',
      contestName: 'INSS 2016',
      positionName: 'Técnico do Seguro Social',
      examYear: 2016,
      bookletCode: 'DEFAULT',
      examFileName: 'inss-2016.pdf',
      examFileSha256: sha,
      keyVersionType: 'FINAL',
      materials: [
        { materialKey: 'M001', type: 'TEXT', content: 'Texto base 1', pages: [1, 2] },
        { materialKey: 'M002', type: 'CASE', content: 'Situação hipotética 2', pages: [3, 4] },
      ],
      questions,
    });

    const [qRows, mRows, linkRows, occRows, keyRows] = await Promise.all([
      handle.db.select({ id: qbQuestions.id }).from(qbQuestions).where(eq(qbQuestions.userId, userId)),
      handle.db.select({ id: qbMaterials.id }).from(qbMaterials).where(eq(qbMaterials.examId, exam!.id)),
      handle.db.select().from(qbQuestionMaterials),
      handle.db
        .select({ id: qbQuestionOccurrences.id })
        .from(qbQuestionOccurrences)
        .where(eq(qbQuestionOccurrences.examId, exam!.id)),
      handle.db
        .select({ id: qbAnswerKeyItems.id, isVoid: qbAnswerKeyItems.isVoid })
        .from(qbAnswerKeyItems)
        .where(eq(qbAnswerKeyItems.answerKeyVersionId, answerKeyVersionId)),
    ]);

    expect(qRows).toHaveLength(120);
    expect(mRows).toHaveLength(2);
    // 20 (M001) + 20 (M002 deduplicado) = 40 links
    expect(linkRows).toHaveLength(40);
    expect(occRows).toHaveLength(120);
    expect(keyRows).toHaveLength(120);
    expect(keyRows.filter((k) => k.isVoid)).toHaveLength(1);

    // Garante que o reuso por SHA-256 devolve exatamente as 120 questoes e materiais em ordem
    const reused = await findReusableExamBySha256(handle.db, sha);
    expect(reused).not.toBeNull();
    expect(reused!.questions).toHaveLength(120);
    expect(reused!.materials).toHaveLength(2);
    expect(reused!.questions[0]!.materialRefs).toEqual(['M001']);
    expect(reused!.questions[48]!.officialStatus).toBe('VOID');
  });
});
