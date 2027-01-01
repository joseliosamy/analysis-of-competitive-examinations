import { z } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import { commitParallelAttempt } from '@/modules/processing/parallel-commit';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import {
  findLocalReading,
  isLocalReaderEnabled,
  LocalDocumentError,
} from '@/server/parallel-reader';

export const runtime = 'nodejs';

const commitSchema = z.object({
  pair: z.string().min(1).max(160),
  marks: z.string().min(1).max(6000),
  examName: z.string().trim().min(1).max(180).optional(),
  takenAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

export async function POST(req: Request) {
  if (!isLocalReaderEnabled()) return reply({ error: 'Indisponível neste ambiente.' }, 404);
  const auth = await requireApiUser(req.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  return measureServerOp('route:/api/processing-jobs/parallel/commit', async () => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return reply({ error: 'JSON inválido.' }, 400);
    }

    const parsed = commitSchema.safeParse(body);
    if (!parsed.success) {
      return reply({ error: 'Confira os dados da tentativa antes de salvar.' }, 400);
    }

    try {
      const reading = await findLocalReading(parsed.data.pair);
      if (!reading) {
        return reply({ error: 'Leitura expirada. Reenvie os PDFs para salvar.' }, 409);
      }

      const db = await getDb();
      const result = await commitParallelAttempt(db, auth.context.user.id, {
        reading,
        marks: parsed.data.marks,
        examName: parsed.data.examName,
        takenAt: parsed.data.takenAt,
      });
      return reply(result, result.alreadyCommitted ? 200 : 201);
    } catch (error) {
      if (error instanceof LocalDocumentError) {
        return reply({ error: error.message }, 422);
      }
      return reply(
        { error: error instanceof Error ? error.message : 'Não foi possível salvar a tentativa.' },
        422,
      );
    }
  });
}
