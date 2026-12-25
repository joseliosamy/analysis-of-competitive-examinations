import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildAnonymousVisitorKey,
  normalizeAccessPath,
  PageAccessService,
} from '@/modules/analytics/access-service';
import { getServerAuthContext } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { runAfterResponse } from '@/server/runtime/after';

const pageviewSchema = z.object({
  path: z.string().min(1).max(500),
  visitorHint: z.string().max(64).optional(),
});

function extractClientIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || null;
  }
  return headers.get('x-real-ip') || null;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json') || contentType.includes('text/plain')) {
      const text = await request.text();
      rawBody = text ? JSON.parse(text) : null;
    } else {
      rawBody = await request.json();
    }
  } catch {
    return new NextResponse(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  const parsed = pageviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return new NextResponse(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  const normalizedPath = normalizeAccessPath(parsed.data.path);
  if (!normalizedPath) {
    return new NextResponse(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  const clientIp = extractClientIp(request.headers);
  const userAgent = request.headers.get('user-agent');
  const visitorHint = parsed.data.visitorHint;
  const requestHeaders = request.headers;

  runAfterResponse(async () => {
    try {
      let userId: string | null = null;
      try {
        const auth = await getServerAuthContext(requestHeaders);
        userId = auth?.user.id ?? null;
      } catch {
        userId = null;
      }

      const visitorKey = buildAnonymousVisitorKey({
        userId,
        clientIp,
        userAgent,
        clientKey: visitorHint,
      });

      const db = await getDb();
      const service = new PageAccessService(db);
      await service.recordAccess({
        path: normalizedPath,
        userId,
        visitorKey,
      });
    } catch {
      // Silencioso: nunca quebra a experiencia do usuario
    }
  });

  return new NextResponse(null, {
    status: 204,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
