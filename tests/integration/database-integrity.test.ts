import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIsolatedTestDatabase, withTransaction } from '@/server/db';
import {
  examQuestions,
  exams,
  questionClassifications,
  subjects,
  topicNodeClosure,
  topicNodes,
  users,
} from '@/server/db/schema';

describe('Banco de dados — Migrations, Integridade Referencial, Constraints e Transacoes ACID', () => {
  let closeDb: () => Promise<void>;
  let db: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'];

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.db;
    closeDb = isolated.close;
  });

  afterAll(async () => {
    await closeDb();
  });

  it('reconstroi todas as 15 tabelas a partir das migrations SQL versionadas em drizzle/', async () => {
    const result = await db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    const tableNames = result.rows.map((row) => String((row as { table_name: string }).table_name));
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'accounts',
        'audit_events',
        'exam_questions',
        'exam_subject_weights',
        'exams',
        'import_batches',
        'import_items',
        'question_classifications',
        'scoring_presets',
        'sessions',
        'subjects',
        'topic_node_closure',
        'topic_nodes',
        'users',
        'verifications',
      ]),
    );
  });

  it('impoe constraints de unicidade, answer_state vs selected_answer e ON DELETE RESTRICT na taxonomia', async () => {
    const [user] = await db
      .insert(users)
      .values({ name: 'Candidato Teste', email: 'db-integrity@example.com' })
      .returning();
    expect(user).toBeDefined();
    const userId = user!.id;

    // 1. Criar duas materias e nos homonimos "Concessao" em caminhos distintos (permitido por BR-013)
    const [prev] = await db
      .insert(subjects)
      .values({ userId, name: 'Direito Previdenciario', normalizedName: 'direito previdenciario' })
      .returning();
    const [adm] = await db
      .insert(subjects)
      .values({ userId, name: 'Direito Administrativo', normalizedName: 'direito administrativo' })
      .returning();

    const [prevConcessao] = await db
      .insert(topicNodes)
      .values({
        userId,
        subjectId: prev!.id,
        parentId: null,
        name: 'Concessao',
        normalizedName: 'concessao',
      })
      .returning();
    const [admConcessao] = await db
      .insert(topicNodes)
      .values({
        userId,
        subjectId: adm!.id,
        parentId: null,
        name: 'Concessao',
        normalizedName: 'concessao',
      })
      .returning();

    expect(prevConcessao!.id).not.toBe(admConcessao!.id);

    // 2. UNIQUE NULLS NOT DISTINCT bloqueia irmao duplicado na raiz (parent_id IS NULL)
    await expect(
      db.insert(topicNodes).values({
        userId,
        subjectId: prev!.id,
        parentId: null,
        name: 'Concessao',
        normalizedName: 'concessao',
      }),
    ).rejects.toThrow();

    // 3. Criar filho e validar ON DELETE RESTRICT ao tentar excluir pai com descendente
    const [child] = await db
      .insert(topicNodes)
      .values({
        userId,
        subjectId: prev!.id,
        parentId: prevConcessao!.id,
        name: 'Requisitos',
        normalizedName: 'requisitos',
      })
      .returning();

    await db.insert(topicNodeClosure).values([
      { ancestorId: prevConcessao!.id, descendantId: prevConcessao!.id, depth: 0 },
      { ancestorId: child!.id, descendantId: child!.id, depth: 0 },
      { ancestorId: prevConcessao!.id, descendantId: child!.id, depth: 1 },
    ]);

    await expect(
      db.delete(topicNodes).where(eq(topicNodes.id, prevConcessao!.id)),
    ).rejects.toThrow();

    // 4. Criar prova e validar constraints de questao (BR-002 e BR-011)
    const [exam] = await db
      .insert(exams)
      .values({
        userId,
        name: 'Simulado INSS 01',
        takenAt: '2026-12-01',
        pointsPerCorrect: '1.0000',
        pointsPerWrong: '-1.0000',
      })
      .returning();

    // Rejeita BLANK com selectedAnswer preenchido
    await expect(
      db.insert(examQuestions).values({
        userId,
        examId: exam!.id,
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        answerState: 'BLANK',
        selectedAnswer: 'TRUE',
        officialAnswer: 'TRUE',
      }),
    ).rejects.toThrow();

    // Rejeita ANSWERED sem selectedAnswer
    await expect(
      db.insert(examQuestions).values({
        userId,
        examId: exam!.id,
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        answerState: 'ANSWERED',
        selectedAnswer: null,
        officialAnswer: 'TRUE',
      }),
    ).rejects.toThrow();

    // Insere questao valida + classificacao primaria
    const [q1] = await db
      .insert(examQuestions)
      .values({
        userId,
        examId: exam!.id,
        questionNumber: 1,
        questionType: 'MULTIPLE_CHOICE',
        optionsJson: [
          { key: 'A', text: 'Opcao A' },
          { key: 'B', text: 'Opcao B' },
        ],
        answerState: 'ANSWERED',
        selectedAnswer: 'A',
        officialAnswer: 'A',
      })
      .returning();

    // Bloqueia duplicidade de numero na mesma prova
    await expect(
      db.insert(examQuestions).values({
        userId,
        examId: exam!.id,
        questionNumber: 1,
        questionType: 'MULTIPLE_CHOICE',
        answerState: 'BLANK',
        selectedAnswer: null,
        officialAnswer: 'A',
      }),
    ).rejects.toThrow();

    // Classificacao primaria unica (indice parcial WHERE is_primary = true)
    await db.insert(questionClassifications).values({
      userId,
      examQuestionId: q1!.id,
      subjectId: prev!.id,
      topicNodeId: child!.id,
      isPrimary: true,
    });

    await expect(
      db.insert(questionClassifications).values({
        userId,
        examQuestionId: q1!.id,
        subjectId: adm!.id,
        topicNodeId: admConcessao!.id,
        isPrimary: true,
      }),
    ).rejects.toThrow();

    // ON DELETE RESTRICT impede excluir no que possui questao classificada
    await expect(db.delete(topicNodes).where(eq(topicNodes.id, child!.id))).rejects.toThrow();
  });

  it('executa rollback transacional ACID completo em caso de erro intermediario (sem gravacao parcial)', async () => {
    const [user] = await db
      .insert(users)
      .values({ name: 'Teste ACID', email: 'acid-rollback@example.com' })
      .returning();

    await expect(
      withTransaction(db, async (tx) => {
        await tx.insert(exams).values({
          userId: user!.id,
          name: 'Prova que deve sofrer rollback',
          takenAt: '2026-12-10',
        });

        throw new Error('Falha simulada no meio da transacao');
      }),
    ).rejects.toThrow(/Falha simulada/);

    const persisted = await db.select().from(exams).where(eq(exams.userId, user!.id));
    expect(persisted).toHaveLength(0);
  });
});
