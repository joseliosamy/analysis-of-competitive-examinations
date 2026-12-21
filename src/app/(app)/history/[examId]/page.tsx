import { redirect } from 'next/navigation';

export default async function LegacyHistoryDetailRedirect({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await params;
  redirect(`/provas/${examId}`);
}
