import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  ClipboardList,
  ContactRound,
  Flame,
  FolderKanban,
  Inbox,
  MailCheck,
  History,
  LayoutDashboard,
  Megaphone,
  ScrollText,
  SendHorizontal,
  Settings,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import { ROUTES } from '@/lib/constants/routes';
import type { Permission } from '@/lib/constants/permissions';
import { hasPermission } from '@/lib/constants/permissions';
import type { AuthUser } from '@/lib/types/auth';

export interface DashboardNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission?: Permission;
  superAdminOnly?: boolean;
}

export const DASHBOARD_NAV_ITEMS: DashboardNavItem[] = [
  { label: 'Dashboard', href: ROUTES.dashboard.root, icon: LayoutDashboard },
  {
    label: 'Sender Accounts',
    href: ROUTES.dashboard.senderAccounts,
    icon: SendHorizontal,
    permission: 'sender_accounts',
  },
  { label: 'Email Warm-up', href: ROUTES.dashboard.warmup, icon: Flame, permission: 'warmup' },
  {
    label: 'Email Verifier',
    href: ROUTES.dashboard.verify,
    icon: MailCheck,
    permission: 'email_verifier',
  },
  { label: 'Reply Inbox', href: ROUTES.dashboard.inbox, icon: Inbox, permission: 'inbox' },
  {
    label: 'Contacts',
    href: ROUTES.dashboard.contacts,
    icon: ContactRound,
    permission: 'contacts',
  },
  {
    label: 'Segments',
    href: ROUTES.dashboard.segments,
    icon: FolderKanban,
    permission: 'segments',
  },
  {
    label: 'Templates',
    href: ROUTES.dashboard.templates,
    icon: ClipboardList,
    permission: 'templates',
  },
  {
    label: 'Campaigns',
    href: ROUTES.dashboard.campaigns,
    icon: Megaphone,
    permission: 'campaigns',
  },
  {
    label: 'Analytics',
    href: ROUTES.dashboard.analytics,
    icon: BarChart3,
    permission: 'analytics',
  },
  { label: 'History', href: ROUTES.dashboard.history, icon: History, permission: 'history' },
  {
    label: 'Team and Users',
    href: ROUTES.dashboard.team,
    icon: UsersRound,
    permission: 'team',
  },
  {
    label: 'Settings',
    href: ROUTES.dashboard.settings,
    icon: Settings,
    permission: 'settings',
  },
  {
    label: 'Super Admin',
    href: ROUTES.dashboard.admin,
    icon: ShieldCheck,
    superAdminOnly: true,
  },
  {
    label: 'Logs',
    href: ROUTES.dashboard.logs,
    icon: ScrollText,
    superAdminOnly: true,
  },
];

export function getVisibleNavItems(user: AuthUser | null | undefined): DashboardNavItem[] {
  return DASHBOARD_NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly) return Boolean(user?.isSuperAdmin);
    if (!item.permission) return true;
    return hasPermission(user, item.permission);
  });
}

export function isActiveDashboardRoute(pathname: string, href: string): boolean {
  if (href === ROUTES.dashboard.root) {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}
