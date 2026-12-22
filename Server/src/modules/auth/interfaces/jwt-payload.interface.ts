export interface JwtPayload {
  sub: string;
  email: string;
  workspaceId?: string;
  actingAsWorkspaceId?: string;
  roles?: string[];
}
