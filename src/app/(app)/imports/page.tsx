import { ImportWorkspace } from '@/components/imports/import-workspace';
import { buildMasterPrompt, formatTaxonomyForPrompt } from '@/modules/imports/master-prompt';
import { ImportService } from '@/modules/imports/service';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function ImportsPage() {
  const { user } = await requireUser('/imports');
  const db = await getDb();

  const [taxonomyTree, history] = await Promise.all([
    new TaxonomyService(db).getTaxonomyTree(user.id, { includeInactive: false }),
    new ImportService(db).listHistory(user.id, 25),
  ]);

  const masterPromptText = buildMasterPrompt(formatTaxonomyForPrompt(taxonomyTree));

  return (
    <ImportWorkspace
      initialTaxonomyTree={taxonomyTree}
      initialHistory={history}
      masterPromptText={masterPromptText}
    />
  );
}
