import { AdminBusinessDetailsDashboard } from '@/components/admin/admin-business-details-dashboard';

export default async function AdminBusinessDetailsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <AdminBusinessDetailsDashboard businessId={businessId} />;
}
