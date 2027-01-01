import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthAccountService } from '@/modules/authentication/service';
import { ExamRepository } from '@/modules/exams/repository';
import { AuditRepository } from '@/server/audit/repository';
import { createAuthInstance } from '@/server/auth/config';
import { createIsolatedTestDatabase } from '@/server/db';
import { accounts, sessions } from '@/server/db/schema';
import { ResourceNotFoundOrForbiddenError } from '@/server/repositories/base';

function extractCookieHeader(response: Response): string {
  const setCookie = response.headers.getSetCookie?.() ?? [];
  if (setCookie.length > 0) {
    return setCookie.map((part) => part.split(';')[0]).join('; ');
  }
  const single = response.headers.get('set-cookie');
  return single ? (single.split(';')[0] ?? '') : '';
}

describe('Autenticacao Better Auth, Sessoes e Isolamento Multi-Tenant (Usuario A vs Usuario B)', () => {
  let closeDb: () => Promise<void>;
  let db: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'];
  let auth: ReturnType<typeof createAuthInstance>;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.db;
    closeDb = isolated.close;
    auth = createAuthInstance(db);
  });

  afterAll(async () => {
    await closeDb();
  });

  it('aceita os dois endereços locais em desenvolvimento e rejeita outras origens', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    try {
      const localAuth = createAuthInstance(db);
      for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
        const response = await localAuth.handler(
          new Request('http://localhost:3000/api/auth/sign-in/email', {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin },
            body: JSON.stringify({ email: 'missing@example.com', password: 'password123' }),
          }),
        );
        expect(response.status).not.toBe(403);
      }
      expect(localAuth.options.trustedOrigins).toContain('http://127.0.0.1:3000');
      expect(localAuth.options.trustedOrigins).not.toContain('http://example.com');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('valida cadastro, hash seguro de senha, login, cookie HttpOnly, sessao valida e revogacao no logout', async () => {
    const plainPassword = 'SenhaForte#2026';

    // 1. Cadastro invalido (senha curta < 8 caracteres)
    const weakSignUp = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Curta',
          email: 'curta@example.com',
          password: '123',
        }),
      }),
    );
    expect(weakSignUp.status).toBeGreaterThanOrEqual(400);

    // 2. Cadastro valido
    const signUpResponse = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Usuario Alfa',
          email: 'alfa@example.com',
          password: plainPassword,
        }),
      }),
    );
    expect(signUpResponse.status).toBe(200);
    const signUpData = (await signUpResponse.json()) as { user: { id: string; email: string } };
    expect(signUpData.user.email).toBe('alfa@example.com');

    // Confirma que a senha nunca e armazenada em texto puro
    const [accountRow] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, signUpData.user.id))
      .limit(1);
    expect(accountRow?.password).toBeTruthy();
    expect(accountRow?.password).not.toBe(plainPassword);

    // 3. Login invalido e rejeitado
    const badLogin = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'alfa@example.com',
          password: 'SenhaErrada#999',
        }),
      }),
    );
    expect(badLogin.status).toBeGreaterThanOrEqual(400);

    // 4. Login valido retorna cookie HttpOnly + SameSite=Lax
    const goodLogin = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'alfa@example.com',
          password: plainPassword,
        }),
      }),
    );
    expect(goodLogin.status).toBe(200);
    const rawSetCookie = goodLogin.headers.get('set-cookie') ?? '';
    expect(rawSetCookie.toLowerCase()).toContain('httponly');
    expect(rawSetCookie.toLowerCase()).toContain('samesite=lax');

    const cookieHeader = extractCookieHeader(goodLogin);
    expect(cookieHeader).toContain('better-auth.session_token=');

    // 5. Sessao valida reconhecida no servidor
    const validSession = await auth.api.getSession({
      headers: new Headers({ cookie: cookieHeader }),
    });
    expect(validSession?.user.id).toBe(signUpData.user.id);

    // 6. Logout revoga a sessao no servidor
    const signOutResponse = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-out', {
        method: 'POST',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(signOutResponse.status).toBe(200);

    // Reutilizacao do cookie revogado nao autentica mais
    const afterLogout = await auth.api.getSession({
      headers: new Headers({ cookie: cookieHeader }),
    });
    expect(afterLogout).toBeNull();
  });

  it('garante isolamento estrito entre Usuario A e Usuario B impedindo acesso, alteracao e exclusao cruzada (anti-IDOR)', async () => {
    const signUpA = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Usuario A',
          email: 'usuario-a@example.com',
          password: 'PasswordUserA#2026',
        }),
      }),
    );
    const signUpB = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Usuario B',
          email: 'usuario-b@example.com',
          password: 'PasswordUserB#2026',
        }),
      }),
    );

    const userA = ((await signUpA.json()) as { user: { id: string } }).user;
    const userB = ((await signUpB.json()) as { user: { id: string } }).user;

    const examRepo = new ExamRepository(db);
    const auditRepo = new AuditRepository(db);
    const accountService = new AuthAccountService(db);

    // Usuario A cria sua prova privada (com auditoria transacional)
    const examA = await examRepo.createWithAudit(userA.id, {
      name: 'Prova Privada do Usuario A',
      board: 'Cebraspe',
      takenAt: '2026-12-15',
    });

    // Usuario B cria sua propria prova
    const examB = await examRepo.createWithAudit(userB.id, {
      name: 'Prova Privada do Usuario B',
      board: 'FGV',
      takenAt: '2026-12-16',
    });

    // 1. Leitura cruzada por ID manipulado retorna null
    expect(await examRepo.findOwnedById(userB.id, examA.id)).toBeNull();
    expect(await examRepo.findOwnedById(userA.id, examB.id)).toBeNull();

    // 2. Listagem retorna exclusivamente registros do proprietario
    const listA = await examRepo.listOwned(userA.id);
    const listB = await examRepo.listOwned(userB.id);
    expect(listA.map((e) => e.id)).toEqual([examA.id]);
    expect(listB.map((e) => e.id)).toEqual([examB.id]);

    // 3. Tentativa de alteracao cruzada falha e mantem registro de A intacto
    await expect(
      examRepo.updateOwned(userB.id, examA.id, { name: 'Tentativa de invasao' }),
    ).rejects.toBeInstanceOf(ResourceNotFoundOrForbiddenError);

    const reloadedA = await examRepo.findOwnedById(userA.id, examA.id);
    expect(reloadedA?.name).toBe('Prova Privada do Usuario A');

    // 4. Tentativa de exclusao cruzada falha e preserva registro de A
    await expect(examRepo.deleteOwned(userB.id, examA.id)).rejects.toBeInstanceOf(
      ResourceNotFoundOrForbiddenError,
    );
    expect(await examRepo.findOwnedById(userA.id, examA.id)).not.toBeNull();

    // 5. Auditoria de A e invisivel para B
    expect(await auditRepo.listByEntity(userA.id, 'EXAM', examA.id)).toHaveLength(1);
    expect(await auditRepo.listByEntity(userB.id, 'EXAM', examA.id)).toHaveLength(0);

    // 6. Usuario B nao consegue revogar sessao ativa de A manipulando sessionId
    const [sessionA] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userA.id))
      .limit(1);
    expect(sessionA).toBeDefined();
    await expect(accountService.revokeOwnedSession(userB.id, sessionA!.id)).rejects.toBeInstanceOf(
      ResourceNotFoundOrForbiddenError,
    );

    // 7. Operacoes legitimas de A sobre seus proprios registros funcionam normalmente
    const updatedA = await examRepo.updateOwned(userA.id, examA.id, {
      name: 'Prova A Atualizada',
    });
    expect(updatedA.name).toBe('Prova A Atualizada');
    expect(updatedA.version).toBe(2);

    const deletedA = await examRepo.deleteOwned(userA.id, examA.id);
    expect(deletedA.deletedId).toBe(examA.id);
    expect(await examRepo.findOwnedById(userA.id, examA.id)).toBeNull();
  });
});
