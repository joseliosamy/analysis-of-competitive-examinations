import { invalidateTenantExamCache, invalidateTenantTaxonomyCache } from '@/lib/cache/tags';
import { ImportError } from '@/modules/imports/errors';
import { ImportService } from '@/modules/imports/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { handleImportApiError, importOk } from '../_helpers';

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) {
    return auth.response;
  }

  const rate = checkRateLimit(`import:commit:${auth.context.user.id}`, {
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleImportApiError(
      new ImportError(
        'RATE_LIMITED',
        429,
        `Limite de confirmações excedido. Tente novamente em ${rate.retryAfterSeconds}s.`,
        { retryAfterSeconds: rate.retryAfterSeconds },
      ),
    );
  }

  try {
    const body = await request.json();
    const db = await getDb();
    const service = new ImportService(db);
    const result = await service.commitImport(auth.context.user.id, body);
    invalidateTenantExamCache(auth.context.user.id, result.examId);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    return importOk({ result }, 201);
  } catch (err) {
    return handleImportApiError(err);
  }
}
