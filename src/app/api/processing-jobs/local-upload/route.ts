import { NextResponse } from 'next/server';
import { requireApiUser } from '@/server/auth/session';
import { getStorageProvider, sanitizeStorageKey } from '@/server/storage';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

/**
 * Endpoint auxiliar para upload local quando STORAGE_PROVIDER=LOCAL (dev/testes).
 * Em producao com R2, o upload e feito diretamente via presigned URL no bucket Cloudflare R2.
 */
export async function PUT(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  const storage = getStorageProvider();
  if (storage.providerName !== 'LOCAL') {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LOCAL_UPLOAD_DISABLED',
          message: 'Upload local desabilitado quando STORAGE_PROVIDER=R2.',
        },
      },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const rawKey = searchParams.get('key') ?? '';
    const key = sanitizeStorageKey(rawKey);
    const contentType = request.headers.get('content-type') ?? 'application/octet-stream';
    const bytes = Buffer.from(await request.arrayBuffer());

    if (bytes.length === 0) {
      return NextResponse.json(
        { ok: false, error: { code: 'EMPTY_FILE', message: 'O arquivo enviado está vazio.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }

    await storage.putObject({ key, body: bytes, contentType });
    return NextResponse.json({ ok: true, data: { key, sizeBytes: bytes.length } }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'UPLOAD_ERROR',
          message: err instanceof Error ? err.message : 'Falha ao gravar arquivo.',
        },
      },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }
}
