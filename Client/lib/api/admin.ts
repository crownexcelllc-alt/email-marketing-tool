import { apiRequest } from '@/lib/api/fetcher';
import { normalizeSession } from '@/lib/api/auth';
import type {
  AdminBusinessDetails,
  AdminBusinessSummary,
  AdminUser,
  AdminWorkspaceOption,
  CreateAdminUserInput,
  WorkspaceRole,
  UpdateAdminUserInput,
} from '@/lib/types/admin';
import type { AuthSession } from '@/lib/types/auth';
import type { WorkspaceDataAccess } from '@/lib/types/team';

export async function listAdminUsers(): Promise<AdminUser[]> {
  return apiRequest<AdminUser[]>({ method: 'GET', url: '/admin/users' });
}

export async function listAdminWorkspaceOptions(): Promise<AdminWorkspaceOption[]> {
  return apiRequest<AdminWorkspaceOption[]>({ method: 'GET', url: '/admin/users/workspaces' });
}

export async function listAdminBusinesses(): Promise<AdminBusinessSummary[]> {
  return apiRequest<AdminBusinessSummary[]>({ method: 'GET', url: '/admin/businesses' });
}

export async function getAdminBusiness(id: string): Promise<AdminBusinessDetails> {
  return apiRequest<AdminBusinessDetails>({ method: 'GET', url: `/admin/businesses/${id}` });
}

export async function startAdminBusinessSession(id: string): Promise<AuthSession> {
  const payload = await apiRequest<unknown>({
    method: 'POST',
    url: `/admin/businesses/${id}/session`,
  });
  return normalizeSession(payload);
}

export async function startAdminBusinessUserSession(
  businessId: string,
  userId: string,
): Promise<AuthSession> {
  const payload = await apiRequest<unknown>({
    method: 'POST',
    url: `/admin/businesses/${businessId}/users/${userId}/session`,
  });
  return normalizeSession(payload);
}

export async function deleteAdminWorkspace(
  id: string,
): Promise<{ storageCleanupFailed: boolean }> {
  return apiRequest<{ status: string; storageCleanupFailed: boolean }>({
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
  permissions?: string[],
): Promise<void> {
  await apiRequest<
    { status: string },
    { role: WorkspaceRole; dataAccess: WorkspaceDataAccess; permissions?: string[] }
  >({
    method: 'PATCH',
    url: '/admin/users/' + userId + '/workspaces/' + workspaceId + '/role',
    data: { role, dataAccess, permissions },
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
