import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildAnonymousVisitorKey,
  normalizeAccessPath,
  PageAccessService,
} from '@/modules/analytics/access-service';
import { ACCESS_WINDOWS } from '@/modules/analytics/access-types';
import { createIsolatedTestDatabase } from '@/server/db';
import { pageAccessEvents, users } from '@/server/db/schema';

// Mock de sessão/DB para testar os Route Handlers diretamente com o banco isolado PGlite
let mockDbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
let mockCurrentRole: 'ADMIN' | 'USER' | null = null;
let mockCurrentUserId: string | null = null;

vi.mock('@/server/db', async () => {
  const actual = await vi.importActual<typeof import('@/server/db')>('@/server/db');
  return {
    ...actual,
    getDb: async () => mockDbHandle.db,
  };
});

vi.mock('@/server/auth/session', async () => {
  const actual = await vi.importActual<typeof import('@/server/auth/session')>(
    '@/server/auth/session',
  );
  const { NextResponse } = await import('next/server');
  return {
    ...actual,
    getServerAuthContext: async () => {
      if (!mockCurrentRole || !mockCurrentUserId) return null;
      return {
        user: {
          id: mockCurrentUserId,
          name: mockCurrentRole === 'ADMIN' ? 'Admin' : 'User',
          email: `${mockCurrentRole.toLowerCase()}@example.com`,
          emailVerified: true,
          role: mockCurrentRole,
          accountStatus: 'ACTIVE',
        },
        session: {
          id: 'sess-test',
          userId: mockCurrentUserId,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      };
    },
    requireApiAdmin: async () => {
      if (!mockCurrentRole || !mockCurrentUserId) {
        return {
          ok: false as const,
          response: NextResponse.json({ ok: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
        };
      }
      if (mockCurrentRole !== 'ADMIN') {
        return {
          ok: false as const,
          response: NextResponse.json({ ok: false, error: { code: 'FORBIDDEN' } }, { status: 403 }),
        };
      }
      return {
        ok: true as const,
        context: {
          user: {
            id: mockCurrentUserId,
            name: 'Admin',
            email: 'admin@example.com',
            emailVerified: true,
            role: 'ADMIN' as const,
            accountStatus: 'ACTIVE',
          },
          session: {
            id: 'sess-test',
            userId: mockCurrentUserId,
            expiresAt: new Date(Date.now() + 3600_000),
          },
        },
      };
    },
  };
});

describe('Rastreamento de Acessos e Painel /admin (30m a 365d)', () => {
  let adminId: string;
  let userId: string;

  beforeAll(async () => {
    mockDbHandle = await createIsolatedTestDatabase();
    const [admin] = await mockDbHandle.db
      .insert(users)
      .values({ name: 'Admin Traffic', email: 'admin-traffic@example.com', role: 'ADMIN' })
      .returning();
    const [user] = await mockDbHandle.db
      .insert(users)
      .values({ name: 'User Traffic', email: 'user-traffic@example.com', role: 'USER' })
      .returning();
    adminId = admin!.id;
    userId = user!.id;
  });

  afterAll(async () => {
    await mockDbHandle.close();
  });

  it('normaliza rotas dinamicas, remove query strings e ignora rotas tecnicas/estaticas', () => {
    expect(
      normalizeAccessPath('/provas/550e8400-e29b-41d4-a716-446655440000?tab=gabarito#top'),
    ).toBe('/provas/[id]');
    expect(normalizeAccessPath('/questoes/12345/')).toBe('/questoes/[id]');
    expect(normalizeAccessPath('/desempenho?board=FGV')).toBe('/desempenho');
    expect(normalizeAccessPath('/')).toBe('/');

    // Ignorados
    expect(normalizeAccessPath('/api/health')).toBeNull();
    expect(normalizeAccessPath('/_next/static/chunk.js')).toBeNull();
    expect(normalizeAccessPath('/favicon.ico')).toBeNull();
    expect(normalizeAccessPath('/logo.png')).toBeNull();
    expect(normalizeAccessPath('')).toBeNull();
  });

  it('gera visitorKey anonimo sem expor IP bruto', () => {
    const key = buildAnonymousVisitorKey({
      clientIp: '192.168.10.25',
      userAgent: 'Mozilla/5.0',
      clientKey: 'abc',
    });
    expect(key.startsWith('v_')).toBe(true);
    expect(key).not.toContain('192.168');
    expect(key.length).toBeLessThanOrEqual(64);
  });

  it('agrega corretamente todas as 7 janelas temporais (30m a 365d) e isola eventos fora da janela', async () => {
    const svc = new PageAccessService(mockDbHandle.db);
    const now = new Date('2026-12-25T18:00:00.000Z');
    const min = 60 * 1000;
    const hour = 60 * min;
    const day = 24 * hour;

    const events = [
      // Dentro de 30m (2 acessos, 2 visitantes: userId + anon1)
      { path: '/provas', userId, visitorKey: 'u_1', createdAt: new Date(now.getTime() - 10 * min) },
      { path: '/questoes', userId: null, visitorKey: 'v_anon_1', createdAt: new Date(now.getTime() - 20 * min) },
      // Entre 30m e 1h (1 acesso do mesmo userId -> 30m=2, 1h=3, unique em 1h=2)
      { path: '/provas', userId, visitorKey: 'u_1', createdAt: new Date(now.getTime() - 45 * min) },
      // Entre 1h e 12h (1 acesso de adminId -> 12h=4, unique=3)
      { path: '/desempenho', userId: adminId, visitorKey: 'u_admin', createdAt: new Date(now.getTime() - 5 * hour) },
      // Entre 12h e 1d (1 acesso de anon2 -> 1d=5, unique=4)
      { path: '/notas-de-corte', userId: null, visitorKey: 'v_anon_2', createdAt: new Date(now.getTime() - 18 * hour) },
      // Entre 1d e 7d (1 acesso -> 7d=6)
      { path: '/provas', userId, visitorKey: 'u_1', createdAt: new Date(now.getTime() - 3 * day) },
      // Entre 7d e 30d (1 acesso -> 30d=7)
      { path: '/questoes', userId: null, visitorKey: 'v_anon_3', createdAt: new Date(now.getTime() - 20 * day) },
      // Entre 30d e 365d (1 acesso -> 365d=8)
      { path: '/provas', userId, visitorKey: 'u_1', createdAt: new Date(now.getTime() - 120 * day) },
      // Fora de 365d (400 dias atras -> deve ser excluido de TODAS as 7 janelas!)
      { path: '/antiga', userId: null, visitorKey: 'v_old', createdAt: new Date(now.getTime() - 400 * day) },
    ];

    for (const ev of events) {
      await svc.recordAccess(ev);
    }

    const expectedCounts: Record<(typeof ACCESS_WINDOWS)[number], number> = {
      '30m': 2,
      '1h': 3,
      '12h': 4,
      '1d': 5,
      '7d': 6,
      '30d': 7,
      '365d': 8,
    };

    for (const win of ACCESS_WINDOWS) {
      const summary = await svc.getAdminAccessSummary(win, now);
      expect(summary.window).toBe(win);
      expect(summary.totalAccesses).toBe(expectedCounts[win]);
      expect(summary.series.length).toBeGreaterThan(0);
      expect(summary.topPages.some((p) => p.path === '/antiga')).toBe(false);
    }

    const summary1h = await svc.getAdminAccessSummary('1h', now);
    expect(summary1h.uniqueVisitors).toBe(2);
    expect(summary1h.topPage?.path).toBe('/provas');
    expect(summary1h.topPage?.count).toBe(2);
    // Janela anterior de 30m (entre -60m e -30m) teve 1 evento; atual teve 2 -> +100%
    const summary30m = await svc.getAdminAccessSummary('30m', now);
    expect(summary30m.previousPeriodAccesses).toBe(1);
    expect(summary30m.changePct).toBe(100);
  });

  it('POST /api/analytics/pageview registra acesso sem bloquear e ignora payloads invalidos', async () => {
    const { POST } = await import('@/app/api/analytics/pageview/route');

    mockCurrentRole = 'USER';
    mockCurrentUserId = userId;

    const okRes = await POST(
      new Request('http://localhost/api/analytics/pageview', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'VitestAgent/1.0',
          'x-forwarded-for': '10.0.0.1',
        },
        body: JSON.stringify({
          path: '/provas/550e8400-e29b-41d4-a716-446655440000?view=resumo',
          visitorHint: 'hint-1',
        }),
      }),
    );
    expect(okRes.status).toBe(204);

    // Payload invalido ou rota /api tambem responde 204 sem quebrar
    const ignoredRes = await POST(
      new Request('http://localhost/api/analytics/pageview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: '/api/health' }),
      }),
    );
    expect(ignoredRes.status).toBe(204);

    const rows = await mockDbHandle.db.select().from(pageAccessEvents);
    expect(rows.some((r) => r.path === '/provas/[id]' && r.userId === userId)).toBe(true);
    expect(rows.some((r) => r.path === '/api/health')).toBe(false);
  });

  it('GET /api/admin/access bloqueia nao-admin (403), valida janela (400) e responde 200 para ADMIN', async () => {
    const { GET } = await import('@/app/api/admin/access/route');

    // Usuario comum -> 403
    mockCurrentRole = 'USER';
    mockCurrentUserId = userId;
    const forbiddenRes = await GET(new Request('http://localhost/api/admin/access?window=7d'));
    expect(forbiddenRes.status).toBe(403);

    // Admin com janela invalida -> 400
    mockCurrentRole = 'ADMIN';
    mockCurrentUserId = adminId;
    const badRes = await GET(new Request('http://localhost/api/admin/access?window=999d'));
    expect(badRes.status).toBe(400);

    // Admin com janela valida -> 200
    const okRes = await GET(new Request('http://localhost/api/admin/access?window=365d'));
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as { ok: boolean; data: { window: string; totalAccesses: number } };
    expect(json.ok).toBe(true);
    expect(json.data.window).toBe('365d');
    expect(json.data.totalAccesses).toBeGreaterThanOrEqual(1);
  });
});
