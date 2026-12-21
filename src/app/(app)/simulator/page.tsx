import { redirect } from 'next/navigation';

export default async function LegacySimulatorRedirect({
  searchParams,
}: {
  searchParams: Promise<{ examId?: string }>;
}) {
  const resolved = await searchParams;
  const qs = resolved.examId ? `?examId=${encodeURIComponent(resolved.examId)}` : '';
  redirect(`/notas-de-corte${qs}`);
}
