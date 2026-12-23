import type { Metadata } from 'next';
import { AdminMaintenanceWorkspace } from '@/components/admin/admin-maintenance-workspace';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { requireAdmin } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Painel Administrativo — Concurso Analytics',
};

export default async function AdminPage() {
  await requireAdmin('/admin');
  const initialConfig = await getMaintenanceConfig();

  return <AdminMaintenanceWorkspace initialConfig={initialConfig} />;
}
