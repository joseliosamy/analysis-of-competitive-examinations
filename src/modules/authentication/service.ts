import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import { sessions, users } from '@/server/db/schema';
import { assertOwnedResource, assertValidUuid } from '@/server/repositories/base';

export const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'O nome deve ter pelo menos 2 caracteres.')
    .max(100, 'O nome deve ter no maximo 100 caracteres.'),
});

export interface ActiveSessionSummary {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

export class AuthAccountService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async getProfile(userId: string) {
    const validUserId = assertValidUuid(userId, 'userId');
    const [record] = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        emailVerified: users.emailVerified,
        accountStatus: users.accountStatus,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, validUserId))
      .limit(1);

    return assertOwnedResource(record, 'Perfil de usuario');
  }

  async updateProfileName(userId: string, rawInput: unknown) {
    const validUserId = assertValidUuid(userId, 'userId');
    const input = updateProfileSchema.parse(rawInput);

    return withTransaction(this.db, async (tx) => {
      const [current] = await tx
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.id, validUserId))
        .limit(1);

      const owned = assertOwnedResource(current, 'Perfil de usuario');

      const [updated] = await tx
        .update(users)
        .set({
          name: input.name,
          updatedAt: new Date(),
        })
        .where(eq(users.id, validUserId))
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          accountStatus: users.accountStatus,
          updatedAt: users.updatedAt,
        });

      const result = assertOwnedResource(updated, 'Perfil de usuario');

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'USER',
          entityId: validUserId,
          action: 'UPDATE_PROFILE',
          beforeJson: { name: owned.name },
          afterJson: { name: result.name },
        },
        tx,
      );

      return result;
    });
  }

  async listActiveSessions(userId: string): Promise<ActiveSessionSummary[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    return this.db
      .select({
        id: sessions.id,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
        ipAddress: sessions.ipAddress,
        userAgent: sessions.userAgent,
      })
      .from(sessions)
      .where(eq(sessions.userId, validUserId))
      .orderBy(desc(sessions.createdAt));
  }

  async revokeOwnedSession(userId: string, sessionId: string): Promise<{ revokedId: string }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validSessionId = assertValidUuid(sessionId, 'sessionId');

    const [deleted] = await this.db
      .delete(sessions)
      .where(and(eq(sessions.id, validSessionId), eq(sessions.userId, validUserId)))
      .returning({ id: sessions.id });

    const owned = assertOwnedResource(deleted, 'Sessao');
    return { revokedId: owned.id };
  }
}
