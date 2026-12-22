import { redirect } from 'next/navigation';
import { ROUTES } from '@/lib/constants/routes';

export default function BusinessPage() {
  redirect(ROUTES.dashboard.team);
}
