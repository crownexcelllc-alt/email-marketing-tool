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
  SETTINGS = 'settings',
}

export const PERMISSION_VALUES = Object.values(Permission);

export const ALL_PERMISSIONS_WILDCARD = '*';

/** Empty/absent → ['*'] (unrestricted); otherwise every key must be '*' or a real Permission. */
export function normalizePermissions(permissions: string[] | undefined): {
  permissions: string[];
  invalid: string[];
} {
  if (!permissions || permissions.length === 0) {
    return { permissions: [ALL_PERMISSIONS_WILDCARD], invalid: [] };
  }

  const invalid = permissions.filter(
    (p) => p !== ALL_PERMISSIONS_WILDCARD && !PERMISSION_VALUES.includes(p as Permission),
  );

  return {
    permissions: permissions.includes(ALL_PERMISSIONS_WILDCARD)
      ? [ALL_PERMISSIONS_WILDCARD]
      : permissions,
    invalid,
  };
}
