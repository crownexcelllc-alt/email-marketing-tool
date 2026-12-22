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
  | 'team'
  | 'settings';

export const ALL_PERMISSIONS_WILDCARD = '*';

export type FeatureAccessLevel = 'none' | 'view' | 'edit';

export function getFeatureAccessLevel(
  permissions: string[] | undefined,
  permission: Permission,
): FeatureAccessLevel {
  const grants = permissions ?? [ALL_PERMISSIONS_WILDCARD];
  if (grants.includes(ALL_PERMISSIONS_WILDCARD) || grants.includes(permission)) return 'edit';
  if (grants.includes(`${permission}:edit`)) return 'edit';
  if (grants.includes(`${permission}:view`)) return 'view';
  return 'none';
}

export function setFeatureAccessLevel(
  permissions: string[],
  permission: Permission,
  level: FeatureAccessLevel,
): string[] {
  const remaining = permissions.filter(
    (grant) => grant !== permission && !grant.startsWith(`${permission}:`),
  );
  return level === 'none' ? remaining : [...remaining, `${permission}:${level}`];
}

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
  { value: 'team', label: 'Team and Users' },
  { value: 'settings', label: 'Settings' },
];

/**
 * Super Admins always have access. Missing permission lists preserve legacy
 * unrestricted behavior, while an explicit empty list denies every feature.
 */
export function hasPermission(user: AuthUser | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;

  return getFeatureAccessLevel(user.permissions, permission) !== 'none';
}

export function canEditFeature(
  user: AuthUser | null | undefined,
  permission: Permission,
): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  return getFeatureAccessLevel(user.permissions, permission) === 'edit';
}
