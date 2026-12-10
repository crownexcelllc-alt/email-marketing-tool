import type { AuthUser } from '@/lib/types/auth';

/**
 * Feature permission keys — mirrors the server's Permission enum
 * (Server/src/common/constants/permission.enum.ts). Keep these in sync.
 */
export type Permission =
  | 'contacts'
  | 'campaigns'
  | 'templates'
  | 'sender_accounts'
  | 'warmup'
  | 'inbox'
  | 'segments'
  | 'analytics'
  | 'email_verifier'
  | 'history'
  | 'settings';

export const ALL_PERMISSIONS_WILDCARD = '*';

export const PERMISSION_OPTIONS: Array<{ value: Permission; label: string }> = [
  { value: 'contacts', label: 'Contacts' },
  { value: 'campaigns', label: 'Campaigns' },
  { value: 'templates', label: 'Templates' },
  { value: 'sender_accounts', label: 'Sender Accounts' },
  { value: 'warmup', label: 'Email Warm-up' },
  { value: 'inbox', label: 'Reply Inbox' },
  { value: 'segments', label: 'Segments' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'email_verifier', label: 'Email Verifier' },
  { value: 'history', label: 'History' },
  { value: 'settings', label: 'Settings' },
];

/**
 * Whether the user can access a given feature. Super Admins and users whose
 * permissions include the '*' wildcard (the default — unrestricted) always
 * pass; restriction only applies once narrowed to a specific subset.
 */
export function hasPermission(user: AuthUser | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;

  const permissions = user.permissions?.length ? user.permissions : [ALL_PERMISSIONS_WILDCARD];
  return permissions.includes(ALL_PERMISSIONS_WILDCARD) || permissions.includes(permission);
}
