import { NextResponse } from 'next/server';
import { z } from 'zod';
import { identifyExamMatch } from '@/modules/processing/catalog-matcher';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const identifyBodySchema = z.object({
  examSha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  catalogExamId: z.string().uuid().optional(),
  board: z.string().trim().max(80).nullable().optional(),
  year: z.number().int().min(1980).max(2100).nullable().optional(),
  title: z.string().trim().max(200).nullable().optional(),
  bookletCode: z.string().trim().max(80).nullable().optional(),
  hasUserKeyFile: z.boolean().optional(),
  hasUserAnswers: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  try {
    const body = identifyBodySchema.parse(await request.json());
    const db = await getDb();
    const match = await identifyExamMatch(db, auth.context.user.id, body);

    return NextResponse.json(
      { ok: true, data: match },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Dados inválidos para identificação da prova.';
    return NextResponse.json(
      { ok: false, error: { code: 'IDENTIFY_ERROR', message: msg } },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }
}
