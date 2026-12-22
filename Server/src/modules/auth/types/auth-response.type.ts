import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';
import { UserAccountStatus } from '../../users/schemas/user.schema';

export interface PublicUserProfile {
  id: string;
  fullName: string;
  email: string;
  defaultWorkspaceId: string | null;
  workspaceId?: string;
  workspaces: Array<{
    workspaceId: string;
    role: WorkspaceRole;
  }>;
  isSuperAdmin: boolean;
  permissions: string[];
  status: UserAccountStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AuthResponse {
  accessToken: string;
  tokenType: 'Bearer';
  user: PublicUserProfile;
}
