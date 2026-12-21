import { redirect } from 'next/navigation';

export default function LegacyHistoryCompareRedirect() {
  redirect('/provas?tab=evolucao');
}
