import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import { type AuditEventRecord, auditEvents } from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';

export interface RecordAuditEventInput {
  entityType:
    'USER' | 'EXAM' | 'QUESTION' | 'SUBJECT' | 'TOPIC_NODE' | 'IMPORT_BATCH' | 'HISTORICAL_CONTEST';
  entityId: string;
  action: string;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  reason?: string | null;
}

export class AuditRepository {
  constructor(private readonly db: AppDatabase) {}

  async record(
    userId: string,
    input: RecordAuditEventInput,
    executor: AppDatabase = this.db,
  ): Promise<AuditEventRecord> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validEntityId = assertValidUuid(input.entityId, 'entityId');

    const [created] = await executor
      .insert(auditEvents)
      .values({
        userId: validUserId,
        entityType: input.entityType,
        entityId: validEntityId,
        action: input.action,
        beforeJson: input.beforeJson ?? null,
        afterJson: input.afterJson ?? null,
        reason: input.reason ?? null,
      })
      .returning();

    if (!created) {
      throw new Error('Falha ao registrar evento de auditoria.');
    }

    return created;
  }

  async listByEntity(
    userId: string,
    entityType: RecordAuditEventInput['entityType'],
    entityId: string,
  ): Promise<AuditEventRecord[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validEntityId = assertValidUuid(entityId, 'entityId');

    return this.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, validUserId),
          eq(auditEvents.entityType, entityType),
          eq(auditEvents.entityId, validEntityId),
        ),
      )
      .orderBy(desc(auditEvents.createdAt));
  }
}
