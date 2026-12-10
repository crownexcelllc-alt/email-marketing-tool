import { apiRequest } from '@/lib/api/fetcher';
import type {
  AddTeamMemberInput,
  Team,
  TeamMember,
  UpdateTeamMemberInput,
} from '@/lib/types/team';

export async function getTeam(): Promise<Team> {
  return apiRequest<Team>({ method: 'GET', url: '/team' });
}

export async function renameWorkspace(name: string): Promise<{ id: string; name: string }> {
  return apiRequest<{ id: string; name: string }, { name: string }>({
    method: 'PATCH',
    url: '/team/workspace',
    data: { name },
  });
}

export async function addTeamMember(input: AddTeamMemberInput): Promise<TeamMember> {
  return apiRequest<TeamMember, AddTeamMemberInput>({
    method: 'POST',
    url: '/team/members',
    data: input,
  });
}

export async function updateTeamMember(
  id: string,
  input: UpdateTeamMemberInput,
): Promise<TeamMember> {
  return apiRequest<TeamMember, UpdateTeamMemberInput>({
    method: 'PATCH',
    url: `/team/members/${id}`,
    data: input,
  });
}

export async function removeTeamMember(id: string): Promise<void> {
  await apiRequest<{ status: string }>({ method: 'DELETE', url: `/team/members/${id}` });
}
