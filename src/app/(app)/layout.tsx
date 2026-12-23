import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { MaintenanceScreen } from '@/components/maintenance/maintenance-screen';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { DEFAULT_GLOBAL_MAINTENANCE_MESSAGE } from '@/modules/maintenance/types';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Concurso Analytics',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProtectedAppLayout({ children }: { children: React.ReactNode }) {
  const [{ user }, maintenanceConfig] = await Promise.all([
    requireUser('/provas'),
    getMaintenanceConfig(),
  ]);

  if (maintenanceConfig.globalMaintenance && user.role !== 'ADMIN') {
    return (
      <MaintenanceScreen
        scope="GLOBAL"
        message={maintenanceConfig.globalMessage || DEFAULT_GLOBAL_MAINTENANCE_MESSAGE}
        allowSignOut
      />
    );
  }

  return (
    <AppShell
      userName={user.name}
      userEmail={user.email}
      userRole={user.role}
      maintenanceConfig={maintenanceConfig}
    >
      {children}
    </AppShell>
  );
}
