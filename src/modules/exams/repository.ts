import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import { type ExamRecord, exams } from '@/server/db/schema';
import { assertOwnedResource, assertValidUuid } from '@/server/repositories/base';

export interface CreateExamRepoInput {
  name: string;
  contestName?: string | null;
  board?: string | null;
  takenAt: string;
  description?: string | null;
  expectedQuestionCount?: number | null;
  originType?:
    'OFFICIAL_CONTEST' | 'OWN_SIMULATED' | 'THIRD_PARTY_SIMULATED' | 'PAST_EXAM' | 'CUSTOM_EXAM';
  evaluationMode?: 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'MIXED';
  pointsPerCorrect?: string;
  pointsPerWrong?: string;
  pointsPerBlank?: string;
  voidPolicy?: 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS';
  allowNegativeScore?: boolean;
}

export interface UpdateExamRepoInput {
  name?: string;
  board?: string | null;
  contestName?: string | null;
  description?: string | null;
}

/**
 * Repositorio base de provas estritamente escopado por userId (anti-IDOR).
 * Toda leitura, atualizacao ou exclusao exige o userId autenticado no servidor.
 */
export class ExamRepository {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async createWithAudit(userId: string, input: CreateExamRepoInput): Promise<ExamRecord> {
    const validUserId = assertValidUuid(userId, 'userId');

    return withTransaction(this.db, async (tx) => {
      const [created] = await tx
        .insert(exams)
        .values({
          userId: validUserId,
          name: input.name,
          contestName: input.contestName ?? null,
          board: input.board ?? null,
          takenAt: input.takenAt,
          description: input.description ?? null,
          expectedQuestionCount: input.expectedQuestionCount ?? null,
          originType: input.originType ?? 'OWN_SIMULATED',
          evaluationMode: input.evaluationMode ?? 'MULTIPLE_CHOICE',
          pointsPerCorrect: input.pointsPerCorrect ?? '1.0000',
          pointsPerWrong: input.pointsPerWrong ?? '0.0000',
          pointsPerBlank: input.pointsPerBlank ?? '0.0000',
          voidPolicy: input.voidPolicy ?? 'EXCLUDE_FROM_TOTAL',
          allowNegativeScore: input.allowNegativeScore ?? true,
        })
        .returning();

      const exam = assertOwnedResource(created, 'Prova');

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: exam.id,
          action: 'CREATE_EXAM',
          afterJson: { name: exam.name, takenAt: exam.takenAt, originType: exam.originType },
        },
        tx,
      );

      return exam;
    });
  }

  async findOwnedById(userId: string, examId: string): Promise<ExamRecord | null> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const [record] = await this.db
      .select()
      .from(exams)
      .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
      .limit(1);

    return record ?? null;
  }

  async listOwned(userId: string, limit = 50, offset = 0): Promise<ExamRecord[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    return this.db
      .select()
      .from(exams)
      .where(eq(exams.userId, validUserId))
      .orderBy(desc(exams.takenAt), desc(exams.createdAt))
      .limit(Math.min(Math.max(1, limit), 100))
      .offset(Math.max(0, offset));
  }

  async updateOwned(
    userId: string,
    examId: string,
    input: UpdateExamRepoInput,
  ): Promise<ExamRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    return withTransaction(this.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      const current = assertOwnedResource(existing, 'Prova');

      const [updated] = await tx
        .update(exams)
        .set({
          name: input.name ?? current.name,
          board: input.board !== undefined ? input.board : current.board,
          contestName: input.contestName !== undefined ? input.contestName : current.contestName,
          description: input.description !== undefined ? input.description : current.description,
          version: current.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .returning();

      const saved = assertOwnedResource(updated, 'Prova');

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: saved.id,
          action: 'UPDATE_EXAM',
          beforeJson: { name: current.name, board: current.board },
          afterJson: { name: saved.name, board: saved.board },
        },
        tx,
      );

      return saved;
    });
  }

  async deleteOwned(userId: string, examId: string): Promise<{ deletedId: string }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    return withTransaction(this.db, async (tx) => {
      const [deleted] = await tx
        .delete(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .returning({ id: exams.id, name: exams.name });

      const removed = assertOwnedResource(deleted, 'Prova');

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: removed.id,
          action: 'DELETE_EXAM',
          beforeJson: { name: removed.name },
        },
        tx,
      );

      return { deletedId: removed.id };
    });
  }
}
