import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  decodeQuestionShortCode,
  parseQuestionPublicId,
} from '@/lib/question-short-link';
import { getDb } from '@/server/db';
import { qbQuestions } from '@/server/db/schema';

export const dynamic = 'force-dynamic';

interface ShortQuestionRedirectPageProps {
  params: Promise<{ code: string }>;
}

export default async function ShortQuestionRedirectPage({
  params,
}: ShortQuestionRedirectPageProps) {
  const { code } = await params;

  const publicId = parseQuestionPublicId(code);
  if (publicId !== null) {
    const db = await getDb();
    const [found] = await db
      .select({ id: qbQuestions.id, publicId: qbQuestions.publicId })
      .from(qbQuestions)
      .where(eq(qbQuestions.publicId, publicId))
      .limit(1);

    if (!found) {
      notFound();
    }

    redirect(`/questoes/banco?qId=${encodeURIComponent(String(found.publicId))}`);
  }

  const questionId = decodeQuestionShortCode(code);

  if (!questionId) {
    notFound();
  }

  redirect(`/questoes/banco?qId=${encodeURIComponent(questionId)}`);
}
