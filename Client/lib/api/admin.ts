import { apiRequest } from '@/lib/api/fetcher';
import type {
  AdminUser,
  AdminWorkspaceOption,
  CreateAdminUserInput,
  WorkspaceRole,
  UpdateAdminUserInput,
} from '@/lib/types/admin';
import type { WorkspaceDataAccess } from '@/lib/types/team';

export async function listAdminUsers(): Promise<AdminUser[]> {
  return apiRequest<AdminUser[]>({ method: 'GET', url: '/admin/users' });
}

export async function listAdminWorkspaceOptions(): Promise<AdminWorkspaceOption[]> {
  return apiRequest<AdminWorkspaceOption[]>({ method: 'GET', url: '/admin/users/workspaces' });
}

export async function deleteAdminWorkspace(id: string): Promise<void> {
  await apiRequest<{ status: string }>({
    method: 'DELETE',
    url: `/admin/users/workspaces/${id}`,
  });
}

export async function transferAdminUserWorkspace(
  userId: string,
  sourceWorkspaceId: string,
  targetWorkspaceId: string,
  targetRole: WorkspaceRole,
  includeData: boolean,
): Promise<void> {
  await apiRequest<
    { status: string },
    {
      sourceWorkspaceId: string;
      targetWorkspaceId: string;
      targetRole: WorkspaceRole;
      includeData: boolean;
    }
  >({
    method: 'POST',
    url: `/admin/users/${userId}/transfer-workspace`,
    data: { sourceWorkspaceId, targetWorkspaceId, targetRole, includeData },
  });
}

export async function updateAdminUserWorkspaceRole(
  userId: string,
  workspaceId: string,
  role: WorkspaceRole,
  dataAccess: WorkspaceDataAccess,
): Promise<void> {
  await apiRequest<{ status: string }, { role: WorkspaceRole; dataAccess: WorkspaceDataAccess }>({
    method: 'PATCH',
    url: '/admin/users/' + userId + '/workspaces/' + workspaceId + '/role',
    data: { role, dataAccess },
  });
}

export async function createAdminUser(input: CreateAdminUserInput): Promise<AdminUser> {
  return apiRequest<AdminUser, CreateAdminUserInput>({
    method: 'POST',
    url: '/admin/users',
    data: input,
  });
}

export async function updateAdminUser(
  id: string,
  input: UpdateAdminUserInput,
): Promise<AdminUser> {
  return apiRequest<AdminUser, UpdateAdminUserInput>({
    method: 'PATCH',
    url: `/admin/users/${id}`,
    data: input,
  });
}

export async function resetAdminUserPassword(id: string, newPassword: string): Promise<void> {
  await apiRequest<{ status: string }, { newPassword: string }>({
    method: 'POST',
    url: `/admin/users/${id}/reset-password`,
    data: { newPassword },
  });
}

export async function deleteAdminUser(id: string): Promise<void> {
  await apiRequest<{ status: string }>({
    method: 'DELETE',
    url: `/admin/users/${id}`,
  });
}
