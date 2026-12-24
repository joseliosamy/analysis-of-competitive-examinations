import { getDb } from '../src/server/db';
import { seedCanonicalTaxonomy } from '../src/server/db/seeds/canonical-taxonomy';

async function main() {
  const db = await getDb();
  const result = await seedCanonicalTaxonomy(db);
  process.stdout.write(
    `Catalogo canonico semeado com sucesso: ${result.subjectsInserted} materias novas, ${result.topicsInserted} topicos novos.\n`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Falha ao semear catalogo canonico:', err instanceof Error ? err.message : err);
  process.exit(1);
});
