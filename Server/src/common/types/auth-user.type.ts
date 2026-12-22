export interface AuthUser {
  sub: string;
  email: string;
  workspaceId?: string;
  /** Present only on a Super Admin token issued for a selected workspace. */
  actingAsWorkspaceId?: string;
  roles?: string[];
  isSuperAdmin?: boolean;
  /** Feature permissions; includes '*' (wildcard) when unrestricted. */
  permissions?: string[];
}
