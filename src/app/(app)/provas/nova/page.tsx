import type { Metadata } from 'next';
import { AdicionarProvaWorkspace } from '@/components/provas/adicionar-prova-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { MASTER_PROMPT_V2_TEXT } from '@/modules/imports/master-prompt';
import { requireUser } from '@/server/auth/session';
import { isLocalReaderEnabled } from '@/server/parallel-reader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Adicionar Prova — Concurso Analytics',
};

export default async function AdicionarProvaPage({
  searchParams,
}: {
  searchParams?: Promise<{ job?: string }>;
}) {
  return measureServerOp('route:/provas/nova', async () => {
    await requireUser('/provas/nova');
    const resolvedSearch = searchParams ? await searchParams : undefined;
    const hasLegacyJob = Boolean(resolvedSearch?.job);
    const localReader = isLocalReaderEnabled();

    return (
      <AdicionarProvaWorkspace
        masterPromptText={MASTER_PROMPT_V2_TEXT}
        localReader={localReader}
        defaultToParallel={localReader && !hasLegacyJob}
      />
    );
  });
}
