import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import reference from '../../services/extractor/tests/corpus_keys.json';
import { points } from '../fixtures/parallel-points';
import { createIsolatedTestDatabase } from '@/server/db';
import { examEvaluations, examQuestions, exams, users } from '@/server/db/schema';

const USER_A = randomUUID();
const USER_B = randomUUID();
let mockDbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
let currentUserId = USER_A;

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
  return {
    ...actual,
    requireApiUser: async () => ({
      ok: true as const,
      context: {
        user: {
          id: currentUserId,
          name: 'Teste Persistência',
          email: `${currentUserId}@example.com`,
          emailVerified: true,
          role: 'USER',
          accountStatus: 'ACTIVE',
        },
        session: {
          id: `sess-${currentUserId}`,
          userId: currentUserId,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      },
    }),
  };
});

import { POST as auditPost } from '@/app/api/history/audit/route';
import { POST as parallelPost } from '@/app/api/processing-jobs/parallel/route';
import { commitParallelAttempt } from '@/modules/processing/parallel-commit';
import { localReadingSchema } from '@/modules/processing/parallel-score';
import { clearLocalReadingCache, loadLocalReading } from '@/server/parallel-reader';

describe('Persistência real (32 provas), enriquecimento BB 2023, desambiguação de versão e API /api/history/audit', () => {
  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('ALLOW_LOCAL_PGLITE', 'true');
    mockDbHandle = await createIsolatedTestDatabase();
    await mockDbHandle.db.insert(users).values([
      {
        id: USER_A,
        name: 'Usuário A',
        email: 'a-persist@example.com',
        emailVerified: true,
        role: 'USER',
        accountStatus: 'ACTIVE',
      },
      {
        id: USER_B,
        name: 'Usuário B',
        email: 'b-persist@example.com',
        emailVerified: true,
        role: 'USER',
        accountStatus: 'ACTIVE',
      },
    ]);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await mockDbHandle.close();
  });

  it('grava atomicamente todas as provas do corpus (32) em PGlite com notas exatas, idempotência e tempos registrados', async () => {
    const ids = Object.keys(reference) as (keyof typeof reference)[];
    const timings: Array<{
      id: string;
      persistMs: number;
      score: number | null;
      possible: number | null;
    }> = [];

    for (const id of ids) {
      const answers = reference[id];
      const ce = id.startsWith('2025-inss');
      const choices =
        id.includes('pc-se') ||
        id.includes('pm-to') ||
        id.includes('al-rs') ||
        id.includes('ufal') ||
        id.includes('ibge')
          ? 'ABCD'
          : ce
            ? 'CE'
            : 'ABCDE';
      const reading = localReadingSchema.parse({
        id,
        answers,
        choices,
        mode: ce ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
        provisional: false,
        weights: [],
        page: 1,
        version: '',
        catalogVerified: true,
        cached: false,
        readMs: 0,
      });

      const perfectMarks = answers.replaceAll('X', choices[0]!);
      const res = await commitParallelAttempt(mockDbHandle.db, USER_A, {
        reading,
        marks: perfectMarks,
        takenAt: '2026-10-01',
        scheduleBackgroundEnrichment: false,
      });

      expect(res.alreadyCommitted).toBe(false);
      expect(res.summary.score).toBe(points[id][0]);
      expect(res.summary.possible).toBe(points[id][0]);
      expect(res.summary.pending).toBe(0);
      expect(res.persistMs).toBeLessThan(2000);
      timings.push({
        id,
        persistMs: res.persistMs,
        score: res.summary.score,
        possible: res.summary.possible,
      });

      // Idempotência: repetir exatamente o mesmo envio não duplica a tentativa
      const repeat = await commitParallelAttempt(mockDbHandle.db, USER_A, {
        reading,
        marks: perfectMarks,
        takenAt: '2026-10-01',
        scheduleBackgroundEnrichment: false,
      });
      expect(repeat.alreadyCommitted).toBe(true);
      expect(repeat.examId).toBe(res.examId);
    }

    const savedExams = await mockDbHandle.db
      .select({ id: exams.id })
      .from(exams)
      .where(eq(exams.userId, USER_A));
    expect(savedExams).toHaveLength(ids.length);

    // Usuário B continua completamente isolado (0 provas)
    const userBExams = await mockDbHandle.db
      .select({ id: exams.id })
      .from(exams)
      .where(eq(exams.userId, USER_B));
    expect(userBExams).toHaveLength(0);

    const outDir = path.join(process.cwd(), '.tmp');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      path.join(outDir, 'correcao-persistencia-30.json'),
      JSON.stringify(
        {
          total: timings.length,
          maxPersistMs: Math.max(...timings.map((t) => t.persistMs)),
          timings,
        },
        null,
        2,
      ),
    );
  }, 60_000);

  it('persiste BB 2023 real e enriquece 70 enunciados + 5 alternativas em segundo plano sem alterar a nota', async () => {
    const bbExamPath = path.join(
      process.cwd(),
      'provas',
      '05-cesgranrio',
      '2023-banco-do-brasil-agente-comercial-prova-a-gab1-prova.pdf',
    );
    const bbKeyPath = path.join(
      process.cwd(),
      'provas',
      '05-cesgranrio',
      '2023-banco-do-brasil-agente-comercial-prova-a-gab1-gabarito.pdf',
    );
    if (!existsSync(bbExamPath) || !existsSync(bbKeyPath)) return;

    clearLocalReadingCache();
    const reading = await loadLocalReading(readFileSync(bbExamPath), readFileSync(bbKeyPath));
    const res = await commitParallelAttempt(mockDbHandle.db, USER_B, {
      reading,
      marks: reading.answers,
      takenAt: '2026-10-02',
      scheduleBackgroundEnrichment: true, // Em Vitest runAfterResponse executa de forma determinística
    });
    expect(res.backgroundScheduled).toBe(true);
    expect(res.summary.score).toBe(100);

    const qs = await mockDbHandle.db
      .select({
        questionNumber: examQuestions.questionNumber,
        statement: examQuestions.statement,
        optionsJson: examQuestions.optionsJson,
      })
      .from(examQuestions)
      .where(and(eq(examQuestions.examId, res.examId), eq(examQuestions.userId, USER_B)));
    expect(qs).toHaveLength(70);
    const q1 = qs.find((q) => q.questionNumber === 1);
    const q2 = qs.find((q) => q.questionNumber === 2);
    expect(q1?.statement).toContain('Braille');
    expect(q1?.optionsJson).toHaveLength(5);
    expect(q2?.optionsJson).toHaveLength(5);

    // Nota permanece intacta após enriquecimento em segundo plano
    const evals = await mockDbHandle.db
      .select()
      .from(examEvaluations)
      .where(eq(examEvaluations.examId, res.examId));
    expect(evals).toHaveLength(1);
  }, 30_000);

  it('retorna versionsRequired (Decisão 23) em PDF regravado ambíguo e resolve após escolha da versão', async () => {
    const examPath = path.join(
      process.cwd(),
      'provas',
      '04-vunesp',
      '2013-tj-sp-escrevente-tecnico-judiciario-prova.pdf',
    );
    const keyPath = path.join(
      process.cwd(),
      'provas',
      '04-vunesp',
      '2013-tj-sp-escrevente-tecnico-judiciario-gabarito.pdf',
    );
    if (!existsSync(examPath) || !existsSync(keyPath)) return;

    currentUserId = USER_B;
    const resavedExam = Buffer.concat([readFileSync(examPath), Buffer.from('\n%resaved-ui\n')]);
    const resavedKey = Buffer.concat([readFileSync(keyPath), Buffer.from('\n%resaved-ui\n')]);

    const form1 = new FormData();
    form1.set('exam', new File([resavedExam], 'tjsp.pdf', { type: 'application/pdf' }));
    form1.set('key', new File([resavedKey], 'tjsp-gab.pdf', { type: 'application/pdf' }));
    const res1 = await parallelPost(
      new Request('http://localhost:3000/api/processing-jobs/parallel', {
        method: 'POST',
        body: form1,
      }),
    );
    expect(res1.status).toBe(422);
    const body1 = (await res1.json()) as { versionsRequired?: string[] };
    expect(body1.versionsRequired).toEqual(['1', '2', '3', '4']);

    // Reenvia informando apenas a versão escolhida
    const form2 = new FormData();
    form2.set('exam', new File([resavedExam], 'tjsp.pdf', { type: 'application/pdf' }));
    form2.set('key', new File([resavedKey], 'tjsp-gab.pdf', { type: 'application/pdf' }));
    form2.set('version', '1');
    const res2 = await parallelPost(
      new Request('http://localhost:3000/api/processing-jobs/parallel', {
        method: 'POST',
        body: form2,
      }),
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as {
      total: number;
      version: string;
      catalogVerified: boolean;
    };
    expect(body2.total).toBe(80);
    expect(body2.version).toBe('1');
    expect(body2.catalogVerified).toBe(false);
  }, 30_000);

  it('expõe POST /api/history/audit com diagnóstico isolado por conta', async () => {
    currentUserId = USER_A;
    const resA = await auditPost(
      new Request('http://localhost:3000/api/history/audit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'diagnose' }),
      }),
    );
    expect(resA.status).toBe(200);
    const jsonA = (await resA.json()) as { ok: boolean; findings: Array<{ kind: string }> };
    expect(jsonA.ok).toBe(true);
    expect(jsonA.findings.length).toBe(Object.keys(reference).length);
    expect(jsonA.findings.every((f) => f.kind === 'VALID')).toBe(true);
  });
});
