import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIsolatedTestDatabase } from '@/server/db';
import { exams } from '@/server/db/schema';
import { eq } from 'drizzle-orm';

const USER_A_ID = randomUUID();
const USER_B_ID = randomUUID();
let mockDbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
let mockUserId: string | null = USER_A_ID;

vi.mock('@/server/db', async () => {
  const actual = await vi.importActual<typeof import('@/server/db')>('@/server/db');
  return {
    ...actual,
    getDb: async () => mockDbHandle.db,
  };
});

vi.mock('@/server/auth/session', async () => {
  const actual =
    await vi.importActual<typeof import('@/server/auth/session')>('@/server/auth/session');
  const { NextResponse } = await import('next/server');
  return {
    ...actual,
    requireApiUser: async () => {
      if (!mockUserId) {
        return {
          ok: false as const,
          response: NextResponse.json({ error: 'Não autenticado.' }, { status: 401 }),
        };
      }
      return {
        ok: true as const,
        context: {
          user: {
            id: mockUserId,
            name: `User ${mockUserId}`,
            email: `${mockUserId}@example.com`,
            emailVerified: true,
            role: 'USER',
            accountStatus: 'ACTIVE',
          },
          session: {
            id: `sess-${mockUserId}`,
            userId: mockUserId,
            expiresAt: new Date(Date.now() + 3600_000),
          },
        },
      };
    },
  };
});

import { POST } from '@/app/api/processing-jobs/parallel/route';
import { clearLocalReadingCache, evictLocalReading } from '@/server/parallel-reader';

const root = process.cwd();
const bcbExamPath = path.join(root, 'provas', '01-cebraspe', '2025-bcb-procap-prova.pdf');
const bcbKeyPath = path.join(root, 'provas', '01-cebraspe', '2025-bcb-procap-gabarito.pdf');
const inss12KeyPath = path.join(
  root,
  'provas',
  '03-fcc',
  '2012-inss-tecnico-seguro-social-gabarito.pdf',
);
const inss16ExamPath = path.join(
  root,
  'poc',
  'fixtures',
  'inss-2016',
  'pv_objetiva_tecn_seguro_social_cad_alga.pdf',
);
const inss16KeyPath = path.join(root, 'poc', 'fixtures', 'inss-2016', 'gab_definitivo_alga.pdf');

function makeFormRequest(fields: Record<string, string | File>, contentLength?: number) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    form.set(k, v);
  }
  const headers = new Headers();
  if (contentLength !== undefined) {
    headers.set('content-length', String(contentLength));
  }
  return new Request('http://localhost:3000/api/processing-jobs/parallel', {
    method: 'POST',
    body: form,
    headers,
  });
}

describe('POST /api/processing-jobs/parallel — cache, erros, multi-tenant e PDFs fora do catálogo', () => {
  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('ALLOW_LOCAL_PGLITE', 'true');
    mockDbHandle = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await mockDbHandle.close();
  });

  beforeEach(() => {
    clearLocalReadingCache();
    mockUserId = USER_A_ID;
  });

  it('recusa requisição não autenticada (401) e arquivos acima de 10 MB (413)', async () => {
    mockUserId = null;
    const unauthRes = await POST(
      makeFormRequest({ pair: '2025-bcb-procap', marks: '-'.repeat(40) }),
    );
    expect(unauthRes.status).toBe(401);

    mockUserId = USER_A_ID;
    const overLimit = await POST(
      makeFormRequest(
        {
          exam: new File([new Uint8Array(10)], 'exam.pdf', { type: 'application/pdf' }),
          key: new File([new Uint8Array(10)], 'key.pdf', { type: 'application/pdf' }),
        },
        31 * 1024 * 1024,
      ),
    );
    expect(overLimit.status).toBe(413);

    const singleFileOverLimit = await POST(
      makeFormRequest({
        exam: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.pdf', {
          type: 'application/pdf',
        }),
        key: new File([new Uint8Array(10)], 'key.pdf', { type: 'application/pdf' }),
      }),
    );
    expect(singleFileOverLimit.status).toBe(413);
  });

  it('instrumenta leitura fria vs quente, trata expiração 409 e isola respostas entre duas contas', async () => {
    if (!existsSync(bcbExamPath) || !existsSync(bcbKeyPath)) return;

    const examBuf = readFileSync(bcbExamPath);
    const keyBuf = readFileSync(bcbKeyPath);

    // 1. Cold read (User A)
    mockUserId = USER_A_ID;
    const coldRes = await POST(
      makeFormRequest({
        exam: new File([examBuf], 'bcb-exam.pdf', { type: 'application/pdf' }),
        key: new File([keyBuf], 'bcb-key.pdf', { type: 'application/pdf' }),
      }),
    );
    expect(coldRes.status).toBe(200);
    const coldJson = (await coldRes.json()) as {
      pair: string;
      total: number;
      cached: boolean;
      catalogVerified: boolean;
    };
    expect(coldJson.pair).toBe('2025-bcb-procap');
    expect(coldJson.total).toBe(40);
    expect(coldJson.cached).toBe(false);
    expect(coldJson.catalogVerified).toBe(true);

    // 2. Warm repeat via pair ID (User A submits all blank -> score = 3 from 3 voids)
    const warmA = await POST(
      makeFormRequest({
        pair: coldJson.pair,
        marks: '-'.repeat(40),
      }),
    );
    expect(warmA.status).toBe(200);
    const warmAJson = (await warmA.json()) as {
      cached: boolean;
      score: number;
      blank: number;
      void: number;
    };
    expect(warmAJson.cached).toBe(true);
    expect(warmAJson.void).toBe(3);
    expect(warmAJson.blank).toBe(37);
    expect(warmAJson.score).toBe(3);

    // 3. Second account (User B) reuses verified public reading without leaking User A's marks
    mockUserId = USER_B_ID;
    const warmB = await POST(
      makeFormRequest({
        pair: coldJson.pair,
        marks: '1 A', // 1 answered, 36 pending, 3 void -> score must be null
      }),
    );
    expect(warmB.status).toBe(200);
    const warmBJson = (await warmB.json()) as {
      cached: boolean;
      score: number | null;
      pending: number;
    };
    expect(warmBJson.cached).toBe(true);
    expect(warmBJson.pending).toBe(36);
    expect(warmBJson.score).toBeNull();

    // 4. Cache expiration returns 409 so client retries with PDFs once
    evictLocalReading(coldJson.pair);
    const expiredRes = await POST(
      makeFormRequest({
        pair: coldJson.pair,
        marks: '-'.repeat(40),
      }),
    );
    expect(expiredRes.status).toBe(409);

    // 5. Neither user had any history entry created
    const examsA = await mockDbHandle.db.select().from(exams).where(eq(exams.userId, USER_A_ID));
    const examsB = await mockDbHandle.db.select().from(exams).where(eq(exams.userId, USER_B_ID));
    expect(examsA).toHaveLength(0);
    expect(examsB).toHaveLength(0);
  }, 30_000);

  it('recusa par trocado do catálogo (422) sem colocar a falha em cache', async () => {
    if (!existsSync(bcbExamPath) || !existsSync(inss12KeyPath)) return;

    const swapped = await POST(
      makeFormRequest({
        exam: new File([readFileSync(bcbExamPath)], 'exam.pdf', { type: 'application/pdf' }),
        key: new File([readFileSync(inss12KeyPath)], 'wrong-key.pdf', { type: 'application/pdf' }),
      }),
    );
    expect(swapped.status).toBe(422);

    // Subsequent valid pair still works cleanly (failure was not cached)
    const valid = await POST(
      makeFormRequest({
        exam: new File([readFileSync(bcbExamPath)], 'exam.pdf', { type: 'application/pdf' }),
        key: new File([readFileSync(bcbKeyPath)], 'key.pdf', { type: 'application/pdf' }),
      }),
    );
    expect(valid.status).toBe(200);
  }, 30_000);

  it('aceita PDF inédito fora do catálogo (INSS 2016) aplicando Decisão 13 (contagens ok, nota oficial pendente)', async () => {
    if (!existsSync(inss16ExamPath) || !existsSync(inss16KeyPath)) return;

    const res = await POST(
      makeFormRequest({
        exam: new File([readFileSync(inss16ExamPath)], 'inss16-exam.pdf', {
          type: 'application/pdf',
        }),
        key: new File([readFileSync(inss16KeyPath)], 'inss16-key.pdf', {
          type: 'application/pdf',
        }),
        marks: '-'.repeat(120),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      pair: string;
      total: number;
      choices: string;
      catalogVerified: boolean;
      score: number | null;
      blank: number;
      void: number;
      sources: unknown[];
    };
    expect(json.pair).toMatch(/^generic:/);
    expect(json.catalogVerified).toBe(false);
    expect(json.total).toBe(120);
    expect(json.choices).toBe('CE');
    expect(json.void).toBe(5);
    expect(json.blank).toBe(115);
    expect(json.score).toBeNull();
    expect(json.sources).toEqual([]);

    // Now test uploading the real INSS 2016 answer sheet photo against the same pair (0 external calls!)
    const sheetPath = path.join(root, 'poc', 'fixtures', 'inss-2016', 'folha_respostas.jpg');
    if (existsSync(sheetPath)) {
      const sheetRes = await POST(
        makeFormRequest({
          pair: json.pair,
          sheet: new File([readFileSync(sheetPath)], 'candidato-nome-cpf.jpg', {
            type: 'image/jpeg',
          }),
        }),
      );
      expect(sheetRes.status).toBe(200);
      const sheetJson = (await sheetRes.json()) as {
        correct: number;
        wrong: number;
        blank: number;
        void: number;
        pending: number;
        sheet?: { externalCallsUsed: number; uncertain: number[]; marks: string };
      };
      expect(sheetJson.sheet?.externalCallsUsed).toBe(0);
      expect(sheetJson.sheet?.uncertain).toEqual([]);
      expect(sheetJson.sheet?.marks).toHaveLength(120);
      expect(sheetJson.pending).toBe(0);
      expect(sheetJson.correct + sheetJson.wrong + sheetJson.blank + sheetJson.void).toBe(120);
    }
  }, 30_000);
});
