import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { hashPassword } from 'better-auth/crypto';

/**
 * Script idempotente para criar ou promover um usuario administrador.
 * Credenciais devem ser fornecidas exclusivamente via variaveis de ambiente:
 *   DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME (opcional)
 */
async function main() {
  const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'Administrador').trim();

  if (!databaseUrl) {
    console.error('Erro: DATABASE_URL ou DATABASE_URL_UNPOOLED nao definida.');
    process.exit(1);
  }
  if (!email || !email.includes('@')) {
    console.error('Erro: informe ADMIN_EMAIL valido.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Erro: ADMIN_PASSWORD deve ter pelo menos 8 caracteres.');
    process.exit(1);
  }

  const sql = neon(databaseUrl);
  const passwordHash = await hashPassword(password);

  const existingUsers = await sql`
    SELECT id FROM users WHERE lower(email) = ${email} LIMIT 1
  `;

  let userId;
  if (existingUsers.length > 0) {
    userId = existingUsers[0].id;
    await sql`
      UPDATE users
      SET name = ${name},
          role = 'ADMIN',
          account_status = 'ACTIVE',
          email_verified = true,
          updated_at = now()
      WHERE id = ${userId}
    `;
  } else {
    userId = crypto.randomUUID();
    await sql`
      INSERT INTO users (id, name, email, email_verified, role, account_status)
      VALUES (${userId}, ${name}, ${email}, true, 'ADMIN', 'ACTIVE')
    `;
  }

  const existingAccounts = await sql`
    SELECT id FROM accounts
    WHERE user_id = ${userId} AND provider_id = 'credential'
    LIMIT 1
  `;

  if (existingAccounts.length > 0) {
    await sql`
      UPDATE accounts
      SET password = ${passwordHash},
          account_id = ${userId},
          updated_at = now()
      WHERE id = ${existingAccounts[0].id}
    `;
  } else {
    const accountRowId = crypto.randomUUID();
    await sql`
      INSERT INTO accounts (id, user_id, account_id, provider_id, password)
      VALUES (${accountRowId}, ${userId}, ${userId}, 'credential', ${passwordHash})
    `;
  }

  // Garante a linha singleton de configuracao de manutencao (padrao: tudo desativado)
  await sql`
    INSERT INTO system_maintenance (id, global_maintenance, global_message, sections_maintenance)
    VALUES ('default', false, null, '{}'::jsonb)
    ON CONFLICT (id) DO NOTHING
  `;

  process.stdout.write(
    `Administrador configurado com sucesso: ${email} (role=ADMIN, id=${userId})\n`,
  );
}

main().catch((err) => {
  console.error('Falha ao configurar administrador:', err instanceof Error ? err.message : err);
  process.exit(1);
});
