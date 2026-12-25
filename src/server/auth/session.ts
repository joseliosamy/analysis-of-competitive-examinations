import 'server-only';
import { cache } from 'react';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import {
  createMaintenanceApiResponse,
  getMaintenanceConfig,
} from '@/modules/maintenance/service';
import {
  evaluateMaintenanceAccess,
  type MaintenanceSectionKey,
  type UserRole,
} from '@/modules/maintenance/types';
import { getDb } from '@/server/db';
import { users } from '@/server/db/schema';
import { getAuth } from './config';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  accountStatus: string;
}

export interface AuthenticatedSession {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface AuthContext {
  user: AuthenticatedUser;
  session: AuthenticatedSession;
}

async function resolveServerAuthContext(requestHeaders?: Headers): Promise<AuthContext | null> {
  const auth = await getAuth();
  const effectiveHeaders = requestHeaders ?? (await headers());
  const result = await auth.api.getSession({ headers: effectiveHeaders });

  if (!result || !result.user || !result.session) {
    return null;
  }

  const rawUser = result.user as Record<string, unknown>;
  let accountStatus =
    typeof rawUser.accountStatus === 'string' ? rawUser.accountStatus : 'ACTIVE';
  let role: UserRole = rawUser.role === 'ADMIN' ? 'ADMIN' : 'USER';

  // Busca role/status direto do banco quando ausente (ex.: instancia Better Auth em cache no dev)
  // ou garante que promocoes/revogacoes de ADMIN tenham efeito imediato.
  if (typeof rawUser.role !== 'string') {
    try {
      const db = await getDb();
      const rows = await db
        .select({ role: users.role, accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.id, result.user.id))
        .limit(1);
      if (rows[0]) {
        role = rows[0].role === 'ADMIN' ? 'ADMIN' : 'USER';
        accountStatus = rows[0].accountStatus;
      }
    } catch {
      // Mantem fallback seguro (USER) em caso de falha transitória
    }
  }

  if (accountStatus !== 'ACTIVE') {
    return null;
  }

  return {
    user: {
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      emailVerified: result.user.emailVerified,
      role,
      accountStatus,
    },
    session: {
      id: result.session.id,
      userId: result.session.userId,
      expiresAt: new Date(result.session.expiresAt),
    },
  };
}

const getCachedServerAuthContext = cache(async (): Promise<AuthContext | null> =>
  resolveServerAuthContext(),
);

export async function getServerAuthContext(requestHeaders?: Headers): Promise<AuthContext | null> {
  if (!requestHeaders) {
    return getCachedServerAuthContext();
  }
  return resolveServerAuthContext(requestHeaders);
}

export async function requireUser(callbackPath?: string): Promise<AuthContext> {
  const context = await getServerAuthContext();
  if (!context) {
    const target = callbackPath
      ? `/login?callbackUrl=${encodeURIComponent(callbackPath)}`
      : '/login';
    redirect(target);
  }
  return context;
}

export async function requireAdmin(callbackPath = '/admin'): Promise<AuthContext> {
  const context = await requireUser(callbackPath);
  if (context.user.role !== 'ADMIN') {
    redirect('/provas');
  }
  return context;
}

export async function requireApiUser(
  requestHeaders: Headers,
  options?: { section?: MaintenanceSectionKey; skipMaintenanceCheck?: boolean },
): Promise<{ ok: true; context: AuthContext } | { ok: false; response: NextResponse }> {
  const [context, maintenance] = await Promise.all([
    getServerAuthContext(requestHeaders),
    options?.skipMaintenanceCheck ? Promise.resolve(null) : getMaintenanceConfig(),
  ]);
  if (!context) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Autenticacao obrigatoria para acessar este recurso.',
          },
        },
        {
          status: 401,
          headers: {
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        },
      ),
    };
  }

  if (maintenance) {
    const decision = evaluateMaintenanceAccess(maintenance, context.user.role, options?.section);
    if (decision.blocked) {
      return {
        ok: false,
        response: createMaintenanceApiResponse(decision.message, decision.scope),
      };
    }
  }

  return { ok: true, context };
}

export async function requireApiAdmin(
  requestHeaders: Headers,
): Promise<{ ok: true; context: AuthContext } | { ok: false; response: NextResponse }> {
  const auth = await requireApiUser(requestHeaders, { skipMaintenanceCheck: true });
  if (!auth.ok) return auth;

  if (auth.context.user.role !== 'ADMIN') {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Acesso restrito a administradores.',
          },
        },
        {
          status: 403,
          headers: {
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        },
      ),
    };
  }

  return auth;
}
