import type { Metadata } from 'next';
import { NotebookBuilderWorkspace } from '@/components/questoes/notebooks/builder/notebook-builder-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { getQuestionsCatalog } from '@/modules/notebooks/catalog-service';
import { previewFilteredQuestions } from '@/modules/notebooks/filter-engine';
import { NotebookFiltersSchema, uuidSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Filtrar Questões — Novo Caderno — Concurso Analytics',
};

export default async function NovoCadernoPage({
  searchParams,
}: {
  searchParams: Promise<{ folderId?: string; cloneFrom?: string; editNotebookId?: string }>;
}) {
  return measureServerOp('route:/questoes/novo-caderno', async () => {
    const [{ user }, sp, db] = await Promise.all([
      requireUser('/questoes/novo-caderno'),
      searchParams,
      getDb(),
    ]);

    const service = new StudyNotebooksService(db);
    const ctx = { tenantId: user.id, userId: user.id };

    const cloneOrEditId = sp.cloneFrom ?? sp.editNotebookId ?? null;
    const validCloneId =
      cloneOrEditId && uuidSchema.safeParse(cloneOrEditId).success ? cloneOrEditId : null;

    const [catalog, folders, presets, notebooks, sourceNotebook] = await Promise.all([
      getQuestionsCatalog(db, ctx),
      service.listFolders(ctx),
      service.listPresets(ctx),
      service.listNotebooks(ctx),
      validCloneId ? service.getNotebookById(ctx, validCloneId).catch(() => null) : Promise.resolve(null),
    ]);

    const initialFiltersJson = sourceNotebook?.filtersJson ?? null;
    const parsedInitialFilters = NotebookFiltersSchema.safeParse(initialFiltersJson ?? {});
    const initialPreview = await previewFilteredQuestions(
      db,
      ctx,
      parsedInitialFilters.success ? parsedInitialFilters.data : {},
    );

    const validFolderId =
      sp.folderId && uuidSchema.safeParse(sp.folderId).success
        ? sp.folderId
        : sourceNotebook?.folderId ?? null;

    return (
      <NotebookBuilderWorkspace
        catalog={catalog}
        initialFolders={folders.map((f) => ({
          ...f,
          deletedAt: f.deletedAt ? f.deletedAt.toISOString() : null,
          createdAt: f.createdAt.toISOString(),
          updatedAt: f.updatedAt.toISOString(),
        }))}
        initialPresets={presets.map((p) => ({
          id: p.id,
          name: p.name,
          filtersJson: p.filtersJson,
          createdAt: p.createdAt.toISOString(),
        }))}
        initialNotebooks={notebooks.map((nb) => ({
          id: nb.id,
          name: nb.name,
          totalQuestions: nb.totalQuestions,
          filtersJson: nb.filtersJson,
        }))}
        initialPreview={initialPreview}
        initialFiltersJson={initialFiltersJson}
        initialFolderId={validFolderId}
        initialNotebookName={sourceNotebook ? `${sourceNotebook.name} (cópia)` : null}
      />
    );
  });
}
