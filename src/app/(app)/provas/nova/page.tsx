import type { Metadata } from 'next';
import { AdicionarProvaWorkspace } from '@/components/provas/adicionar-prova-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { MASTER_PROMPT_V2_TEXT } from '@/modules/imports/master-prompt';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Adicionar Prova — Concurso Analytics',
};

export default async function AdicionarProvaPage() {
  return measureServerOp('route:/provas/nova', async () => {
    await requireUser('/provas/nova');

    return <AdicionarProvaWorkspace masterPromptText={MASTER_PROMPT_V2_TEXT} />;
  });
}
