import { notFound, redirect } from 'next/navigation';
import { decodeQuestionShortCode } from '@/lib/question-short-link';

export const dynamic = 'force-dynamic';

interface ShortQuestionRedirectPageProps {
  params: Promise<{ code: string }>;
}

export default async function ShortQuestionRedirectPage({
  params,
}: ShortQuestionRedirectPageProps) {
  const { code } = await params;
  const questionId = decodeQuestionShortCode(code);

  if (!questionId) {
    notFound();
  }

  redirect(`/questoes/banco?qId=${encodeURIComponent(questionId)}`);
}
