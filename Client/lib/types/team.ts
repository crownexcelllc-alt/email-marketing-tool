export type TeamRole = 'owner' | 'admin' | 'member';
export type WorkspaceDataScope = 'own' | 'all';

export interface WorkspaceDataAccess {
  campaigns: WorkspaceDataScope;
  contacts: WorkspaceDataScope;
  senderAccounts: WorkspaceDataScope;
  templates: WorkspaceDataScope;
  warmup: WorkspaceDataScope;
  inbox: WorkspaceDataScope;
  segments: WorkspaceDataScope;
  analytics: WorkspaceDataScope;
  emailVerifier: WorkspaceDataScope;
  history: WorkspaceDataScope;
}

export interface TeamMember {
  id: string;
  fullName: string;
  email: string;
  role: TeamRole;
  isSuperAdmin: boolean;
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
  status: 'active' | 'disabled';
  createdAt?: string;
}

export interface Team {
  workspace: { id: string; name: string };
  canManage: boolean;
  members: TeamMember[];
}

export interface AddTeamMemberInput {
  fullName: string;
  email: string;
  password: string;
  role: 'admin' | 'member';
  permissions: string[];
  dataAccess?: Partial<WorkspaceDataAccess>;
}

export interface UpdateTeamMemberInput {
  role?: 'admin' | 'member';
  permissions?: string[];
  dataAccess?: Partial<WorkspaceDataAccess>;
  status?: 'active' | 'disabled';
}
