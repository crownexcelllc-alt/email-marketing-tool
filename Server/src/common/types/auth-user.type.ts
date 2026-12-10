export interface AuthUser {
  sub: string;
  email: string;
  workspaceId?: string;
  roles?: string[];
  isSuperAdmin?: boolean;
  /** Feature permissions; includes '*' (wildcard) when unrestricted. */
  permissions?: string[];
}
