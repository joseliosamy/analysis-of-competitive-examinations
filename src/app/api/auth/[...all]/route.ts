import { toNextJsHandler } from 'better-auth/next-js';
import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import {
  canLoginDuringMaintenance,
  canRegisterDuringMaintenance,
  DEFAULT_GLOBAL_MAINTENANCE_MESSAGE,
  type UserRole,
} from '@/modules/maintenance/types';
import { getAuth } from '@/server/auth/config';
import { getDb } from '@/server/db';
import { users } from '@/server/db/schema';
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

  // Bloqueio server-side durante Manutencao Global
  if (url.pathname.endsWith('/sign-up/email') || url.pathname.endsWith('/sign-in/email')) {
    const maintenance = await getMaintenanceConfig();
    if (maintenance.globalMaintenance) {
      if (url.pathname.endsWith('/sign-up/email') && !canRegisterDuringMaintenance(maintenance)) {
        return NextResponse.json(
          {
            code: 'MAINTENANCE_MODE',
            message:
              maintenance.globalMessage ||
              'Cadastro temporariamente suspenso: sistema em manutenção.',
          },
          {
            status: 503,
            headers: {
              'Cache-Control': 'no-store',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          },
        );
      }

      if (url.pathname.endsWith('/sign-in/email')) {
        let email = '';
        try {
          const cloned = request.clone();
          const body = (await cloned.json()) as { email?: unknown };
          email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        } catch {
          email = '';
        }

        let userRole: UserRole | null = null;
        if (email) {
          const db = await getDb();
          const found = await db
            .select({ role: users.role })
            .from(users)
            .where(sql`lower(${users.email}) = ${email}`)
            .limit(1);
          userRole = found[0]?.role === 'ADMIN' ? 'ADMIN' : found[0] ? 'USER' : null;
        }

        if (!canLoginDuringMaintenance(maintenance, userRole)) {
          return NextResponse.json(
            {
              code: 'MAINTENANCE_MODE',
              message:
                maintenance.globalMessage ||
                `${DEFAULT_GLOBAL_MAINTENANCE_MESSAGE} Apenas administradores podem acessar no momento.`,
            },
            {
              status: 503,
              headers: {
                'Cache-Control': 'no-store',
                'X-Robots-Tag': 'noindex, nofollow',
              },
            },
          );
        }
      }
    }
  }

  const auth = await getAuth();
  const handler = toNextJsHandler(auth);
  const response = await handler.POST(request);
  return applyPrivacyHeaders(response);
}
