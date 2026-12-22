/**
 * Feature-area permission keys. These map 1:1 to the main dashboard modules
 * so a Super Admin can grant/restrict exactly what a user account can access.
 *
 * `ALL_PERMISSIONS_WILDCARD` is the default for every existing/self-signup
 * user — it means "no restriction" (legacy/unchanged behavior). Restriction
 * only takes effect once a Super Admin explicitly edits a user's permissions
 * to a specific subset.
 */
export enum Permission {
  CONTACTS = 'contacts',
  CAMPAIGNS = 'campaigns',
  TEMPLATES = 'templates',
  SENDER_ACCOUNTS = 'sender_accounts',
  WARMUP = 'warmup',
  INBOX = 'inbox',
  SEGMENTS = 'segments',
  ANALYTICS = 'analytics',
  EMAIL_VERIFIER = 'email_verifier',
  HISTORY = 'history',
  TEAM = 'team',
  SETTINGS = 'settings',
}

export const PERMISSION_VALUES = Object.values(Permission);

export const ALL_PERMISSIONS_WILDCARD = '*';

export type PermissionAction = 'view' | 'edit';

export function hasFeaturePermission(
  permissions: string[] | undefined,
  required: Permission,
  action: PermissionAction,
): boolean {
  const grants = permissions ?? [ALL_PERMISSIONS_WILDCARD];
  if (grants.includes(ALL_PERMISSIONS_WILDCARD)) return true;
  if (grants.includes(required)) return true;
  if (grants.includes(`${required}:edit`)) return true;
  return action === 'view' && grants.includes(`${required}:view`);
}

/** Absent keeps legacy unrestricted behavior. An explicit empty array denies all features. */
export function normalizePermissions(permissions: string[] | undefined): {
  permissions: string[];
  invalid: string[];
} {
  if (permissions === undefined) {
    return { permissions: [ALL_PERMISSIONS_WILDCARD], invalid: [] };
  }

  if (permissions.length === 0) return { permissions: [], invalid: [] };

  const validScopedPermissions = new Set(
    PERMISSION_VALUES.flatMap((permission) => [`${permission}:view`, `${permission}:edit`]),
  );

  const invalid = permissions.filter(
    (p) =>
      p !== ALL_PERMISSIONS_WILDCARD &&
      !PERMISSION_VALUES.includes(p as Permission) &&
      !validScopedPermissions.has(p),
  );

  return {
    permissions: permissions.includes(ALL_PERMISSIONS_WILDCARD)
      ? [ALL_PERMISSIONS_WILDCARD]
      : permissions,
    invalid,
  };
}
