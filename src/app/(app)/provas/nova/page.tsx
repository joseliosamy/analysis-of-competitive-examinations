import type { Metadata } from 'next';
import { AdicionarProvaWorkspace } from '@/components/provas/adicionar-prova-workspace';
import { buildMasterPrompt } from '@/modules/imports/master-prompt';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Adicionar Prova — Concurso Analytics',
};

export default async function AdicionarProvaPage() {
  await requireUser('/provas/nova');

  return <AdicionarProvaWorkspace masterPromptText={buildMasterPrompt()} />;
}
