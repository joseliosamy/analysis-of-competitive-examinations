import { redirect } from 'next/navigation';

export default async function LegacyExamDetailRedirect({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await params;
  redirect(`/provas/${examId}`);
}
