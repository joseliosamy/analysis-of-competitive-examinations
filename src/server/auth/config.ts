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
  const isHttpsProduction =
    serverEnv.NODE_ENV === 'production' && publicEnv.NEXT_PUBLIC_APP_URL.startsWith('https://');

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
    baseURL: publicEnv.NEXT_PUBLIC_APP_URL,
    trustedOrigins: [publicEnv.NEXT_PUBLIC_APP_URL],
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

export async function getAuth(): Promise<AppAuth> {
  if (!globalForAuth.authPromise) {
    globalForAuth.authPromise = getDb().then((db) => createAuthInstance(db));
  }
  return globalForAuth.authPromise;
}
