import type { WorkspaceDataAccess } from './team';

export type WorkspaceRole = 'owner' | 'admin' | 'member';

export interface AdminUserWorkspaceSummary {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
  dataAccess: WorkspaceDataAccess;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  isSuperAdmin: boolean;
  permissions: string[];
  status: 'active' | 'disabled';
  workspaces: AdminUserWorkspaceSummary[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminWorkspaceOption {
  id: string;
  name: string;
}

export interface CreateAdminUserInput {
  fullName: string;
  email: string;
  password: string;
  isSuperAdmin?: boolean;
  permissions?: string[];
  workspaceId?: string;
  workspaceRole?: WorkspaceRole;
  dataAccess?: Partial<WorkspaceDataAccess>;
  workspaceName?: string;
}

export interface UpdateAdminUserInput {
  fullName?: string;
  isSuperAdmin?: boolean;
  permissions?: string[];
  status?: 'active' | 'disabled';
}
