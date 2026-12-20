import { toNextJsHandler } from 'better-auth/next-js';
import { NextResponse } from 'next/server';
import { getAuth } from '@/server/auth/config';
import { checkRateLimit, extractClientIp } from '@/server/security/rate-limit';

export const dynamic = 'force-dynamic';

const AUTH_POST_RATE_LIMIT = {
  maxRequests: 25,
  windowMs: 60_000, // 25 tentativas por minuto por IP em rotas sensiveis
};

function isRateLimitedAuthPath(pathname: string): boolean {
  return (
    pathname.endsWith('/sign-in/email') ||
    pathname.endsWith('/sign-up/email') ||
    pathname.endsWith('/request-password-reset') ||
    pathname.endsWith('/forget-password')
  );
}

function applyPrivacyHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuth();
  const handler = toNextJsHandler(auth);
  const response = await handler.GET(request);
  return applyPrivacyHeaders(response);
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (isRateLimitedAuthPath(url.pathname)) {
    const ip = extractClientIp(request.headers);
    const limit = checkRateLimit(`auth:${ip}:${url.pathname}`, AUTH_POST_RATE_LIMIT);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'RATE_LIMITED',
            message:
              'Muitas tentativas em curto intervalo. Aguarde alguns segundos e tente novamente.',
          },
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(limit.retryAfterSeconds),
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        },
      );
    }
  }

  const auth = await getAuth();
  const handler = toNextJsHandler(auth);
  const response = await handler.POST(request);
  return applyPrivacyHeaders(response);
}
