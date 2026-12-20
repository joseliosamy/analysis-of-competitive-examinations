import type { Metadata } from 'next';
import { TaxonomyManager } from '@/components/taxonomy/taxonomy-manager';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Taxonomia de Conhecimentos',
};

export default async function TaxonomyPage() {
  const { user } = await requireUser('/taxonomy');
  const db = await getDb();
  const taxonomyService = new TaxonomyService(db);
  const initialTree = await taxonomyService.getTaxonomyTree(user.id, { includeInactive: true });

  return <TaxonomyManager initialTree={initialTree} />;
}
