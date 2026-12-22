import { AuthGuard } from '@/components/auth/auth-guard';
import { FeatureRouteGuard } from '@/components/auth/feature-route-guard';
import { DashboardShell } from '@/components/layout/dashboard-shell';

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthGuard>
      <DashboardShell>
        <FeatureRouteGuard>{children}</FeatureRouteGuard>
      </DashboardShell>
    </AuthGuard>
  );
}
