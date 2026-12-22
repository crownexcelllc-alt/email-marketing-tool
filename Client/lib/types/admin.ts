import type { WorkspaceDataAccess } from './team';
import type {
  ProfileSettings,
  SendingLimitsSettings,
  SmtpSettings,
  TrackingSettings,
} from './settings';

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

export interface AdminBusinessSummary extends AdminWorkspaceOption {
  ownerName: string | null;
  ownerEmail: string | null;
  memberCount: number;
  createdAt?: string;
}

export interface AdminBusinessUser {
  id: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  isSuperAdmin: boolean;
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
  status: 'active' | 'disabled';
  createdAt?: string;
}

export interface AdminBusinessSettings {
  profile: ProfileSettings;
  smtp: SmtpSettings;
  whatsapp: {
    businessAccountId: string;
    phoneNumberId: string;
    defaultLanguage: string;
    webhookConfigured: boolean;
  };
  sendingLimits: SendingLimitsSettings;
  tracking: TrackingSettings;
}

export interface AdminBusinessDetails extends AdminBusinessSummary {
  users: AdminBusinessUser[];
  settings: AdminBusinessSettings;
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
