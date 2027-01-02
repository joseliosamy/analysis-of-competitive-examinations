import { NextResponse } from 'next/server';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import {
  classifyExamQuestionsPersistently,
  discoverOfficialRuleForExam,
} from '@/modules/processing/parallel-classification';
import { isBackgroundExtractionInFlight } from '@/modules/processing/parallel-commit';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { assertValidUuid } from '@/server/repositories/base';

export async function POST(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const { examId } = await context.params;
  let validExamId: string;
  try {
    validExamId = assertValidUuid(examId, 'examId');
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'Identificador de prova inválido.' } },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const userId = auth.context.user.id;

    // Garante posse da prova (anti-IDOR) antes de acionar regra/classificação
    const assessment = new AssessmentService(db);
    await assessment.getExamSummaryOnly(userId, validExamId);

    // Se a extração de enunciados em segundo plano ainda está rodando, retorna progresso atual sem duplicar trabalho
    if (isBackgroundExtractionInFlight(validExamId)) {
      const detail = await assessment.getExamAssessmentDetail(userId, validExamId);
      return NextResponse.json({
        ok: true,
        data: {
          inProgress: true,
          detail,
        },
      });
    }

    const [ruleResult, classificationResult] = await Promise.all([
      discoverOfficialRuleForExam(db, userId, validExamId),
      classifyExamQuestionsPersistently(db, userId, validExamId, {
        batchSize: 15,
        maxBatchesPerCall: 6,
      }),
    ]);

    const detail = await assessment.getExamAssessmentDetail(userId, validExamId);

    return NextResponse.json({
      ok: true,
      data: {
        inProgress: false,
        rule: ruleResult,
        classification: classificationResult,
        detail,
      },
    });
  } catch (error) {
    if (error instanceof AssessmentError) {
      return NextResponse.json(
        { ok: false, error: { code: error.code, message: error.message } },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'CLASSIFY_FAILED',
          message: 'Não foi possível retomar a classificação desta prova.',
        },
      },
      { status: 500 },
    );
  }
}
