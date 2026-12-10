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
