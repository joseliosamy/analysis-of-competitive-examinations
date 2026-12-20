import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { getAuth } from './config';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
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

  const accountStatus =
    typeof (result.user as Record<string, unknown>).accountStatus === 'string'
      ? ((result.user as Record<string, unknown>).accountStatus as string)
      : 'ACTIVE';

  if (accountStatus !== 'ACTIVE') {
    return null;
  }

  return {
    user: {
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      emailVerified: result.user.emailVerified,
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

export async function requireApiUser(
  requestHeaders: Headers,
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

  return { ok: true, context };
}
