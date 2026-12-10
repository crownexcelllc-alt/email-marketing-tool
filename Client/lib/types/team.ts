export type TeamRole = 'owner' | 'admin' | 'member';

export interface TeamMember {
  id: string;
  fullName: string;
  email: string;
  role: TeamRole;
  isSuperAdmin: boolean;
  permissions: string[];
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
}

export interface UpdateTeamMemberInput {
  role?: 'admin' | 'member';
  permissions?: string[];
  status?: 'active' | 'disabled';
}
