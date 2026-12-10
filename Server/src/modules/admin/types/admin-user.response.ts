import { UserAccountStatus } from '../../users/schemas/user.schema';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';

export interface AdminUserWorkspaceSummary {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
}

export interface AdminUserResponse {
  id: string;
  fullName: string;
  email: string;
  isSuperAdmin: boolean;
  permissions: string[];
  status: UserAccountStatus;
  workspaces: AdminUserWorkspaceSummary[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AdminWorkspaceOption {
  id: string;
  name: string;
}
