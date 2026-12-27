import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildQuestionFingerprint } from '@/modules/questions/fingerprint';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  canonicalSubjects,
  canonicalTopicNodes,
  exams,
  qbAnswerKeyItems,
  qbMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  questionComments,
  userQuestionStates,
  users,
} from '@/server/db/schema';

const dbRef: { current: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'] | null } = {
  current: null,
};

vi.mock('@/server/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/db')>();
  return {
    ...actual,
    getDb: async () => {
      if (!dbRef.current) throw new Error('Test DB not initialized');
      return dbRef.current;
    },
  };
});

import { GET as getCatalogSnapshot } from '@/app/api/internal/catalog-snapshot/route';
import { POST as postIngestV2 } from '@/app/api/internal/ingest-v2/route';

const TEST_TOKEN = 'test-internal-ingestion-token-1234567890';

function makeAuthHeaders(token: string = TEST_TOKEN): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function makeSamplePayload(overrides?: {
  stemQ1?: string;
  isAnnulledQ1?: boolean;
  officialAnswerQ1?: string | null;
  canonicalSubjectId?: string;
  canonicalTopicNodeId?: string;
}) {
  return {
    schema_version: '2.0',
    exam: {
      exam_key: 'fgv-2024-rfb-auditor-demo',
      title: 'RFB — Auditor-Fiscal (2024)',
      institution: 'Receita Federal',
      contest: 'RFB 2024',
      board: 'FGV',
      year: 2024,
      exam_date: '2024-05-12',
      positions: ['Auditor-Fiscal'],
      evaluation_mode: 'MIXED',
      area_slug: 'fiscal',
      education_level: 'superior',
      sphere: 'FEDERAL',
      source_url: 'https://conhecimento.fgv.br/concursos/rfb24',
      collected_at: '2026-12-27T12:00:00Z',
      source_hash: 'a'.repeat(64),
      scoring: {
        correct: 1,
        wrong: 0,
        blank: 0,
        void_policy: 'EXCLUDE_FROM_TOTAL',
        allow_negative: false,
      },
    },
    shared_materials: [
      {
        key: 'M001',
        type: 'TEXT',
        title: 'Texto Base I',
        content: 'Considere o texto a seguir para responder às questões 1 e 2.',
        pages: [1],
      },
    ],
    questions: [
      {
        question_number: 1,
        question_type: 'SINGLE_CHOICE',
        stem:
          overrides?.stemQ1 ??
          'A respeito da competência tributária da União, assinale a alternativa correta.',
        options: [
          { key: 'A', text: 'Compete à União instituir o imposto sobre a renda.' },
          { key: 'B', text: 'Compete aos Municípios instituir o IPI.' },
        ],
        shared_material_key: 'M001',
        official_answer:
          overrides?.officialAnswerQ1 !== undefined ? overrides.officialAnswerQ1 : 'A',
        is_annulled: overrides?.isAnnulledQ1 ?? false,
        is_outdated: false,
        difficulty_level: 'MEDIUM',
        canonical_subject_id: overrides?.canonicalSubjectId ?? null,
        canonical_topic_node_id: overrides?.canonicalTopicNodeId ?? null,
      },
      {
        question_number: 2,
        question_type: 'TRUE_FALSE',
        stem: 'A seguridade social compreende saúde, previdência e assistência social.',
        shared_material_key: 'M001',
        official_answer: 'TRUE',
        is_annulled: false,
        is_outdated: false,
      },
    ],
    provenance: {
      quarantined_media_numbers: [14],
      ocr_applied: false,
      source_sha256: 'a'.repeat(64),
    },
  };
}

describe('Internal GitOps Ingestion API (/api/internal/*)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let readerUserId: string;
  let sampleSubjectId: string;
  let sampleTopicId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    dbRef.current = handle.db;

    const [reader] = await handle.db
      .insert(users)
      .values({ name: 'Estudante Demo', email: 'reader-internal@example.com', role: 'USER' })
      .returning({ id: users.id });
    readerUserId = reader!.id;

    const [subj] = await handle.db
      .insert(canonicalSubjects)
      .values({ name: 'Direito Tributário', normalizedName: 'direito tributario' })
      .returning({ id: canonicalSubjects.id });
    sampleSubjectId = subj!.id;

    const [topic] = await handle.db
      .insert(canonicalTopicNodes)
      .values({
        subjectId: sampleSubjectId,
        parentId: null,
        name: 'Competência Tributária',
        normalizedName: 'competencia tributaria',
      })
      .returning({ id: canonicalTopicNodes.id });
    sampleTopicId = topic!.id;
  }, 60_000);

  beforeEach(() => {
    process.env.INGESTION_API_TOKEN = TEST_TOKEN;
  });

  afterAll(async () => {
    delete process.env.INGESTION_API_TOKEN;
    dbRef.current = null;
    await handle.close();
  });

  it('rejeita com 401 sem token ou com token inválido (e 500 se env var ausente)', async () => {
    const reqNoAuthCatalog = new Request('http://localhost/api/internal/catalog-snapshot');
    expect((await getCatalogSnapshot(reqNoAuthCatalog)).status).toBe(401);

    const reqBadAuthCatalog = new Request('http://localhost/api/internal/catalog-snapshot', {
      headers: makeAuthHeaders('wrong-token'),
    });
    expect((await getCatalogSnapshot(reqBadAuthCatalog)).status).toBe(401);

    const reqNoAuthIngest = new Request('http://localhost/api/internal/ingest-v2', {
      method: 'POST',
      body: JSON.stringify(makeSamplePayload()),
    });
    expect((await postIngestV2(reqNoAuthIngest)).status).toBe(401);

    const reqBadAuthIngest = new Request('http://localhost/api/internal/ingest-v2', {
      method: 'POST',
      headers: makeAuthHeaders('wrong-token-same-length-123456789012'),
      body: JSON.stringify(makeSamplePayload()),
    });
    expect((await postIngestV2(reqBadAuthIngest)).status).toBe(401);

    delete process.env.INGESTION_API_TOKEN;
    const reqNoEnv = new Request('http://localhost/api/internal/catalog-snapshot', {
      headers: makeAuthHeaders(TEST_TOKEN),
    });
    expect((await getCatalogSnapshot(reqNoEnv)).status).toBe(500);
  });

  it('ingere prova completa, garante idempotência, preserva ID/favoritos/comentários no update e expõe catalog-snapshot', async () => {
    // 1. Ingestão inicial (201)
    const payload = makeSamplePayload({
      canonicalSubjectId: sampleSubjectId,
      canonicalTopicNodeId: sampleTopicId,
    });

    const res1 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(payload),
      }),
    );
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      exam_id: string;
      inserted_questions: number;
      updated_questions: number;
      skipped_questions: number;
      duration_ms: number;
    };
    expect(body1.inserted_questions).toBe(2);
    expect(body1.updated_questions).toBe(0);
    expect(body1.skipped_questions).toBe(0);
    expect(body1.duration_ms).toBeGreaterThanOrEqual(0);

    const storedExams = await handle.db
      .select()
      .from(exams)
      .where(eq(exams.examKey, payload.exam.exam_key));
    expect(storedExams).toHaveLength(1);
    expect(storedExams[0]!.sourceUrl).toBe(payload.exam.source_url);
    expect(storedExams[0]!.areaSlug).toBe('fiscal');

    const storedMaterials = await handle.db
      .select()
      .from(qbMaterials)
      .where(eq(qbMaterials.examId, body1.exam_id));
    expect(storedMaterials).toHaveLength(1);

    const occsAfter1 = await handle.db
      .select({
        questionNumber: qbQuestionOccurrences.questionNumber,
        questionId: qbQuestionOccurrences.questionId,
      })
      .from(qbQuestionOccurrences)
      .where(eq(qbQuestionOccurrences.examId, body1.exam_id));
    expect(occsAfter1).toHaveLength(2);
    const q1IdOriginal = occsAfter1.find((o) => o.questionNumber === 1)!.questionId;

    // 2. GET /api/internal/catalog-snapshot deve conter taxonomia, filtros e fingerprint da questão 1
    const snapRes = await getCatalogSnapshot(
      new Request('http://localhost/api/internal/catalog-snapshot', {
        headers: makeAuthHeaders(),
      }),
    );
    expect(snapRes.status).toBe(200);
    const snapshot = (await snapRes.json()) as {
      canonical_subjects: Array<{ id: string; name: string; slug: string }>;
      canonical_topic_nodes: Array<{
        id: string;
        subject_id: string;
        depth: number;
        path: string[];
      }>;
      filter_catalog_items: Record<string, Array<{ slug: string }>>;
      existing_fingerprints: Record<
        string,
        { canonical_subject_id: string | null; canonical_topic_node_id: string | null }
      >;
      generated_at: string;
    };
    expect(snapshot.canonical_subjects.some((s) => s.id === sampleSubjectId)).toBe(true);
    expect(
      snapshot.canonical_topic_nodes.some(
        (t) => t.id === sampleTopicId && t.depth === 0 && t.path.length === 1,
      ),
    ).toBe(true);
    expect(Object.keys(snapshot.filter_catalog_items)).toEqual(
      expect.arrayContaining(['AREA', 'EDUCATION', 'DEGREE', 'REGION', 'BOARD']),
    );
    expect(snapshot.filter_catalog_items.AREA!.length).toBeGreaterThan(0);

    const expectedFpQ1 = buildQuestionFingerprint({
      stem: payload.questions[0]!.stem,
      board: 'FGV',
      year: 2024,
    });
    expect(snapshot.existing_fingerprints[expectedFpQ1]).toEqual({
      canonical_subject_id: sampleSubjectId,
      canonical_topic_node_id: sampleTopicId,
    });

    // 3. Reenvio idempotente (200, 0 inseridas, 0 atualizadas, 2 puladas)
    const res2 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(payload),
      }),
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as typeof body1;
    expect(body2.exam_id).toBe(body1.exam_id);
    expect(body2.inserted_questions).toBe(0);
    expect(body2.updated_questions).toBe(0);
    expect(body2.skipped_questions).toBe(2);

    const allExamsCount = await handle.db
      .select({ id: exams.id })
      .from(exams)
      .where(eq(exams.examKey, payload.exam.exam_key));
    expect(allExamsCount).toHaveLength(1);

    const allMatsCount = await handle.db
      .select({ id: qbMaterials.id })
      .from(qbMaterials)
      .where(eq(qbMaterials.examId, body1.exam_id));
    expect(allMatsCount).toHaveLength(1);

    // 4. Atualização segura: adiciona favorito + comentário e depois altera enunciado + is_annulled=true
    await handle.db.insert(userQuestionStates).values({
      tenantId: readerUserId,
      userId: readerUserId,
      questionId: q1IdOriginal,
      isFavorite: true,
      attemptsCount: 3,
      correctCount: 2,
      personalNote: 'Revisar competência tributária.',
    });
    await handle.db.insert(questionComments).values({
      questionId: q1IdOriginal,
      questionFingerprint: expectedFpQ1,
      authorUserId: readerUserId,
      authorDisplayName: 'Estudante Demo',
      content: 'Excelente comentário comunitário.',
    });

    const updatedPayload = makeSamplePayload({
      stemQ1: 'Texto corrigido da questão 1 após retificação oficial.',
      isAnnulledQ1: true,
      officialAnswerQ1: null,
      canonicalSubjectId: sampleSubjectId,
      canonicalTopicNodeId: sampleTopicId,
    });

    const res3 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(updatedPayload),
      }),
    );
    expect(res3.status).toBe(200);
    const body3 = (await res3.json()) as typeof body1;
    expect(body3.inserted_questions).toBe(0);
    expect(body3.updated_questions).toBe(1);
    expect(body3.skipped_questions).toBe(1);

    // ID da questão preservado
    const [q1After] = await handle.db
      .select()
      .from(qbQuestions)
      .where(eq(qbQuestions.id, q1IdOriginal));
    expect(q1After).toBeDefined();
    expect(q1After!.statement).toBe('Texto corrigido da questão 1 após retificação oficial.');

    // Gabarito atualizado para VOID
    const [keyItemAfter] = await handle.db
      .select()
      .from(qbAnswerKeyItems)
      .where(eq(qbAnswerKeyItems.questionId, q1IdOriginal));
    expect(keyItemAfter!.isVoid).toBe(true);

    // Favorito, tentativas e comentário comunitário intactos
    const [stateAfter] = await handle.db
      .select()
      .from(userQuestionStates)
      .where(eq(userQuestionStates.questionId, q1IdOriginal));
    expect(stateAfter!.isFavorite).toBe(true);
    expect(stateAfter!.attemptsCount).toBe(3);
    expect(stateAfter!.correctCount).toBe(2);

    const commentsAfter = await handle.db
      .select()
      .from(questionComments)
      .where(eq(questionComments.questionId, q1IdOriginal));
    expect(commentsAfter).toHaveLength(1);
    expect(commentsAfter[0]!.content).toBe('Excelente comentário comunitário.');
  });

  it('rejeita com 400 payloads inválidos (sem alternativas, número duplicado ou sem gabarito)', async () => {
    const noOptions = makeSamplePayload();
    noOptions.questions[0]!.options = [];
    const res1 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(noOptions),
      }),
    );
    expect(res1.status).toBe(400);

    const duplicated = makeSamplePayload();
    duplicated.questions[1]!.question_number = 1;
    const res2 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(duplicated),
      }),
    );
    expect(res2.status).toBe(400);

    const missingAnswer = makeSamplePayload({ officialAnswerQ1: null, isAnnulledQ1: false });
    const res3 = await postIngestV2(
      new Request('http://localhost/api/internal/ingest-v2', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify(missingAnswer),
      }),
    );
    expect(res3.status).toBe(400);
  });
});
