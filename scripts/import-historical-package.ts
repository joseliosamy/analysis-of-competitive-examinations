import { eq } from 'drizzle-orm';
import { importHistoricalDataPackage } from '@/modules/cutoff-simulator/package-importer';
import { getDb } from '@/server/db';
import { users } from '@/server/db/schema';
import { canUseLocalPglite, parseServerEnv } from '@/server/env';

function getArgValue(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main() {
  const isCommit = process.argv.includes('--commit');
  const mode: 'dry-run' | 'commit' = isCommit ? 'commit' : 'dry-run';
  const packageDir = getArgValue('--dir');
  const userEmail = getArgValue('--user-email');

  if (!packageDir) {
    console.error(
      'Uso: npm run import:historical -- --dir <pasta_extraida> [--dry-run | --commit] [--user-email <email>]',
    );
    process.exit(1);
  }

  const serverEnv = parseServerEnv();
  const isProduction = serverEnv.NODE_ENV === 'production';

  if (isCommit && isProduction) {
    console.error(
      'BLOQUEADO: NODE_ENV=production detectado. A carga inicial do Marco 9.1 não é permitida em produção.',
    );
    process.exit(2);
  }

  const targetDriver = serverEnv.DATABASE_URL
    ? 'neon_configured'
    : canUseLocalPglite()
      ? 'pglite_local'
      : 'unconfigured';

  if (targetDriver === 'unconfigured') {
    console.error('BLOQUEADO: nenhum banco de desenvolvimento configurado.');
    process.exit(2);
  }

  const db = await getDb();

  let targetUserId: string;
  if (userEmail) {
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, userEmail))
      .limit(1);
    if (!existing) {
      throw new Error(`Usuário com e-mail "${userEmail}" não encontrado no banco local.`);
    }
    targetUserId = existing.id;
  } else {
    const [first] = await db.select({ id: users.id }).from(users).limit(1);
    if (first) {
      targetUserId = first.id;
    } else if (mode === 'dry-run') {
      targetUserId = '00000000-0000-4000-8000-000000000000';
    } else {
      throw new Error(
        'Nenhum usuário encontrado no banco local. Informe --user-email ou crie uma conta antes do --commit.',
      );
    }
  }

  const report = await importHistoricalDataPackage({
    db,
    userId: targetUserId,
    packageDir,
    mode,
    targetDriver,
  });

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
