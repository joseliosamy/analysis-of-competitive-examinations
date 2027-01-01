import 'server-only';
import crypto from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { type AppDatabase, getDb } from '@/server/db';
import * as schema from '@/server/db/schema';
import { getAuthSecret, parsePublicEnv, parseServerEnv } from '@/server/env';

export function createAuthInstance(db: AppDatabase) {
  const publicEnv = parsePublicEnv();
  const serverEnv = parseServerEnv();
  const vercelUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  const vercelProductionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : null;
  const isVercelPreview = process.env.VERCEL_ENV === 'preview';

  const effectiveBaseUrl = isVercelPreview && vercelUrl ? vercelUrl : publicEnv.NEXT_PUBLIC_APP_URL;
  const appUrl = new URL(publicEnv.NEXT_PUBLIC_APP_URL);
  const alternateLocalOrigin =
    serverEnv.NODE_ENV === 'development' &&
    appUrl.protocol === 'http:' &&
    (appUrl.hostname === 'localhost' || appUrl.hostname === '127.0.0.1')
      ? `http://${appUrl.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}${appUrl.port ? `:${appUrl.port}` : ''}`
      : null;

  const trustedOrigins = Array.from(
    new Set(
      [publicEnv.NEXT_PUBLIC_APP_URL, alternateLocalOrigin, vercelUrl, vercelProductionUrl].filter(
        (origin): origin is string => Boolean(origin),
      ),
    ),
  );

  const isHttpsProduction =
    serverEnv.NODE_ENV === 'production' && effectiveBaseUrl.startsWith('https://');

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    secret: getAuthSecret(),
    baseURL: effectiveBaseUrl,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      async sendResetPassword({ user }) {
        // Provedor externo de e-mail (SMTP/Resend) ainda nao configurado neste ambiente.
        // Nunca registrar tokens ou links secretos em logs.
        console.warn(
          `[auth] Solicitacao de recuperacao de senha gerada para usuario ${user.id}, mas provedor externo de e-mail nao esta configurado.`,
        );
      },
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: 'USER',
          input: false,
        },
        accountStatus: {
          type: 'string',
          required: false,
          defaultValue: 'ACTIVE',
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 dias
      updateAge: 60 * 60 * 24, // renova apos 24h de atividade
      cookieCache: {
        enabled: false,
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 20 },
        '/sign-up/email': { window: 60, max: 20 },
      },
    },
    advanced: {
      database: {
        generateId: () => crypto.randomUUID(),
      },
      useSecureCookies: isHttpsProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isHttpsProduction,
        path: '/',
      },
    },
    plugins: [nextCookies()],
  });
}

export type AppAuth = ReturnType<typeof createAuthInstance>;

type GlobalAuthState = {
  authPromise?: Promise<AppAuth>;
};

const globalForAuth = globalThis as unknown as GlobalAuthState;
const AUTH_CACHE_VERSION = 'v2-role';

type GlobalAuthVersionedState = {
  authPromise?: Promise<AppAuth>;
  authVersion?: string;
};

export async function getAuth(): Promise<AppAuth> {
  const state = globalForAuth as GlobalAuthVersionedState;
  if (!state.authPromise || state.authVersion !== AUTH_CACHE_VERSION) {
    state.authVersion = AUTH_CACHE_VERSION;
    state.authPromise = getDb().then((db) => createAuthInstance(db));
  }
  return state.authPromise;
}
