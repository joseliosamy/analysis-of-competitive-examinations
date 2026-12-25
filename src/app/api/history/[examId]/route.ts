import { invalidateTenantExamCache } from '@/lib/cache/tags';
import { HistoryError } from '@/modules/history/errors';
import type { UpdateHistoryExamInput } from '@/modules/history/schemas';
import { HistoryService } from '@/modules/history/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { handleHistoryApiError, historyOk, parseHistoryJsonBody } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const record = await new HistoryService(db).getHistoryExamDetail(auth.context.user.id, examId);
    return historyOk({ record });
  } catch (err) {
    return handleHistoryApiError(err);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`history:patch:${auth.context.user.id}`, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleHistoryApiError(
      new HistoryError(
        'RATE_LIMITED',
        429,
        `Muitas atualizações em sequência. Aguarde ${rate.retryAfterSeconds}s.`,
      ),
    );
  }

  const parsed = await parseHistoryJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const updated = await new HistoryService(db).updateExamMetadata(
      auth.context.user.id,
      examId,
      parsed.body as UpdateHistoryExamInput,
    );
    invalidateTenantExamCache(auth.context.user.id, examId);
    return historyOk({ updated });
  } catch (err) {
    return handleHistoryApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`history:delete:${auth.context.user.id}`, {
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleHistoryApiError(
      new HistoryError(
        'RATE_LIMITED',
        429,
        `Muitas operações de exclusão em sequência. Aguarde ${rate.retryAfterSeconds}s.`,
      ),
    );
  }

  const parsed = await parseHistoryJsonBody(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const deleted = await new HistoryService(db).deleteExam(
      auth.context.user.id,
      examId,
      parsed.body,
    );
    invalidateTenantExamCache(auth.context.user.id, examId);
    return historyOk({ deleted });
  } catch (err) {
    return handleHistoryApiError(err);
  }
}
