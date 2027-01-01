import { z } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import {
  applyValidatedHistoryAudit,
  diagnoseAccountHistory,
  type ExamAuditEvidence,
} from '@/modules/history/audit-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const runtime = 'nodejs';

const verifiedKeySchema = z.object({
  officialAnswersByNumber: z.record(z.string(), z.string().nullable()),
  voidNumbers: z.array(z.number().int().positive()).optional(),
  isProvisionalToFinalUpgrade: z.boolean(),
  sourceReason: z.string().min(1).max(300),
});

const evidenceSchema = z.object({
  verifiedKey: verifiedKeySchema.optional(),
  subjectFixes: z
    .array(
      z.object({
        questionNumber: z.number().int().positive(),
        newSubjectId: z.string().uuid(),
        newTopicNodeId: z.string().uuid().nullable().optional(),
      }),
    )
    .optional(),
  hasAnswerSheetAvailable: z.boolean().optional(),
});

const requestSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('diagnose'),
    evidenceByExamId: z.record(z.string().uuid(), evidenceSchema).optional(),
  }),
  z.object({
    mode: z.literal('apply'),
    examId: z.string().uuid(),
    validationPassed: z.boolean(),
    reason: z.string().min(1).max(300),
    evidence: evidenceSchema,
  }),
]);

function normalizeEvidence(raw: z.infer<typeof evidenceSchema>): ExamAuditEvidence {
  return {
    hasAnswerSheetAvailable: raw.hasAnswerSheetAvailable,
    subjectFixes: raw.subjectFixes,
    ...(raw.verifiedKey
      ? {
          verifiedKey: {
            isProvisionalToFinalUpgrade: raw.verifiedKey.isProvisionalToFinalUpgrade,
            sourceReason: raw.verifiedKey.sourceReason,
            voidNumbers: raw.verifiedKey.voidNumbers,
            officialAnswersByNumber: Object.fromEntries(
              Object.entries(raw.verifiedKey.officialAnswersByNumber).map(([k, v]) => [
                Number(k),
                v,
              ]),
            ),
          },
        }
      : {}),
  };
}

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req.headers, { section: 'provas' });
  if (!auth.ok) return auth.response;

  return measureServerOp('route:/api/history/audit', async () => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return reply({ error: 'JSON inválido.' }, 400);
    }

    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return reply({ error: 'Parâmetros inválidos para auditoria de histórico.' }, 400);
    }

    const db = await getDb();
    const userId = auth.context.user.id;

    if (parsed.data.mode === 'diagnose') {
      const normalized: Record<string, ExamAuditEvidence> = {};
      for (const [examId, ev] of Object.entries(parsed.data.evidenceByExamId ?? {})) {
        normalized[examId] = normalizeEvidence(ev);
      }
      const findings = await diagnoseAccountHistory(db, userId, normalized);
      return reply({ ok: true, mode: 'diagnose', findings });
    }

    try {
      const result = await applyValidatedHistoryAudit(db, userId, {
        examId: parsed.data.examId,
        validationPassed: parsed.data.validationPassed,
        reason: parsed.data.reason,
        evidence: normalizeEvidence(parsed.data.evidence),
      });
      return reply({ ok: true, mode: 'apply', result });
    } catch (error) {
      return reply(
        { error: error instanceof Error ? error.message : 'Falha na auditoria da tentativa.' },
        404,
      );
    }
  });
}
