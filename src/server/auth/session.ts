import 'server-only';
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

export async function getServerAuthContext(requestHeaders?: Headers): Promise<AuthContext | null> {
  const auth = await getAuth();
  const effectiveHeaders = requestHeaders ?? (await headers());
  const result = await auth.api.getSession({ headers: effectiveHeaders });

  if (!result || !result.user || !result.session) {
    return null;
  }

  const rawUser = result.user as Record<string, unknown>;
  const accountStatus =
    typeof rawUser.accountStatus === 'string' ? rawUser.accountStatus : 'ACTIVE';

  if (accountStatus !== 'ACTIVE') {
    return null;
  }

  const role: UserRole = rawUser.role === 'ADMIN' ? 'ADMIN' : 'USER';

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
  const context = await getServerAuthContext(requestHeaders);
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

  if (!options?.skipMaintenanceCheck) {
    const maintenance = await getMaintenanceConfig();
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
