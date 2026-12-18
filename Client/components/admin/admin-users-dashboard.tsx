'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AdminUsersTable } from '@/components/admin/admin-users-table';
import { CreateAdminUserDialog } from '@/components/admin/create-admin-user-dialog';
import { EditAdminUserDialog } from '@/components/admin/edit-admin-user-dialog';
import { ResetAdminUserPasswordDialog } from '@/components/admin/reset-admin-user-password-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  createAdminUser,
  deleteAdminWorkspace,
  transferAdminUserWorkspace,
  updateAdminUserWorkspaceRole,
  deleteAdminUser,
  listAdminUsers,
  listAdminWorkspaceOptions,
  resetAdminUserPassword,
  updateAdminUser,
} from '@/lib/api/admin';
import { HttpClientError } from '@/lib/api/errors';
import { ROUTES } from '@/lib/constants/routes';
import { useAuthStore } from '@/lib/stores/auth-store';
import type {
  AdminUser,
  AdminWorkspaceOption,
  CreateAdminUserInput,
  UpdateAdminUserInput,
  WorkspaceRole,
} from '@/lib/types/admin';
import type { WorkspaceDataAccess } from '@/lib/types/team';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

export function AdminUsersDashboard() {
  const router = useRouter();
  const currentUser = useAuthStore((state) => state.user);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [workspaceOptions, setWorkspaceOptions] = useState<AdminWorkspaceOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingWorkspaceId, setDeletingWorkspaceId] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [resettingUser, setResettingUser] = useState<AdminUser | null>(null);

  useEffect(() => {
    if (currentUser && !currentUser.isSuperAdmin) {
      router.replace(ROUTES.dashboard.root);
    }
  }, [currentUser, router]);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);

    try {
      const [usersResult, workspacesResult] = await Promise.all([
        listAdminUsers(),
        listAdminWorkspaceOptions(),
      ]);
      setUsers(usersResult);
      setWorkspaceOptions(workspacesResult);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser?.isSuperAdmin) {
      void loadUsers();
    }
  }, [currentUser, loadUsers]);

  if (!currentUser?.isSuperAdmin) {
    return null;
  }

  const handleCreate = async (input: CreateAdminUserInput) => {
    setIsSaving(true);

    try {
      await createAdminUser(input);
      toast.success('User created.');
      setIsCreateOpen(false);
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdate = async (userId: string, input: UpdateAdminUserInput) => {
    setIsSaving(true);

    try {
      await updateAdminUser(userId, input);
      toast.success('User updated.');
      setEditingUser(null);
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleTransferWorkspace = async (
    userId: string,
    sourceWorkspaceId: string,
    targetWorkspaceId: string,
    targetRole: WorkspaceRole,
    includeData: boolean,
  ) => {
    setIsSaving(true);
    try {
      await transferAdminUserWorkspace(
        userId,
        sourceWorkspaceId,
        targetWorkspaceId,
        targetRole,
        includeData,
      );
      const targetName = workspaceOptions.find((workspace) => workspace.id === targetWorkspaceId)?.name;
      toast.success(
        includeData
          ? 'Workspace and data transferred.'
          : 'User moved to ' + (targetName ?? 'the selected workspace') + '.',
      );
      setEditingUser(null);
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateWorkspaceRole = async (
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
    dataAccess: WorkspaceDataAccess,
  ) => {
    setIsSaving(true);
    try {
      await updateAdminUserWorkspaceRole(userId, workspaceId, role, dataAccess);
      toast.success('Workspace role updated.');
      await loadUsers();
      setEditingUser((current) =>
        current?.id !== userId
          ? current
          : {
              ...current,
              workspaces: current.workspaces.map((workspace) =>
                workspace.workspaceId === workspaceId
                  ? { ...workspace, role, dataAccess }
                  : workspace,
              ),
            },
      );
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetPassword = async (userId: string, newPassword: string) => {
    setIsSaving(true);

    try {
      await resetAdminUserPassword(userId, newPassword);
      toast.success('Password reset.');
      setResettingUser(null);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (user: AdminUser) => {
    const confirmed = window.confirm(`Delete "${user.fullName}" (${user.email})?`);
    if (!confirmed) {
      return;
    }

    setDeletingId(user.id);

    try {
      await deleteAdminUser(user.id);
      toast.success('User deleted.');
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteWorkspace = async (workspace: AdminWorkspaceOption) => {
    const confirmed = window.confirm(
      `Delete workspace "${workspace.name}"? Only empty workspaces can be deleted.`,
    );
    if (!confirmed) return;

    setDeletingWorkspaceId(workspace.id);
    try {
      await deleteAdminWorkspace(workspace.id);
      toast.success('Workspace deleted.');
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setDeletingWorkspaceId(null);
    }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-zinc-100">Admin</h2>
          <p className="text-sm text-zinc-400">
            Create accounts and control exactly what each user can access.
          </p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Create User
        </Button>
      </div>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Users</CardTitle>
        </CardHeader>
        <CardContent>
          <AdminUsersTable
            users={users}
            isLoading={isLoading}
            currentUserId={currentUser.id}
            deletingId={deletingId}
            onEdit={setEditingUser}
            onResetPassword={setResettingUser}
            onDelete={handleDelete}
          />
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Workspaces</CardTitle>
        </CardHeader>
        <CardContent>
          {workspaceOptions.length === 0 ? (
            <p className="text-sm text-zinc-500">No workspaces found.</p>
          ) : (
            <div className="space-y-2">
              {workspaceOptions.map((workspace) => (
                <div
                  key={workspace.id}
                  className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2 transition-colors hover:bg-muted/50"
                >
                  <span className="truncate text-sm text-foreground">{workspace.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Delete workspace ${workspace.name}`}
                    title="Delete empty workspace"
                    disabled={deletingWorkspaceId === workspace.id}
                    onClick={() => void handleDeleteWorkspace(workspace)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <CreateAdminUserDialog
        key={isCreateOpen ? 'create-open' : 'create-closed'}
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        workspaceOptions={workspaceOptions}
        onSubmit={handleCreate}
        isSubmitting={isSaving}
      />

      <EditAdminUserDialog
        key={editingUser ? `edit-${editingUser.id}` : 'edit-closed'}
        open={Boolean(editingUser)}
        onOpenChange={(open) => !open && setEditingUser(null)}
        user={editingUser}
        isSelf={editingUser?.id === currentUser.id}
        onSubmit={handleUpdate}
        workspaceOptions={workspaceOptions}
        currentWorkspaceId={currentUser.workspaceId}
        onTransferWorkspace={handleTransferWorkspace}
        onUpdateWorkspaceRole={handleUpdateWorkspaceRole}
        isSubmitting={isSaving}
      />

      <ResetAdminUserPasswordDialog
        key={resettingUser ? `reset-${resettingUser.id}` : 'reset-closed'}
        open={Boolean(resettingUser)}
        onOpenChange={(open) => !open && setResettingUser(null)}
        user={resettingUser}
        onSubmit={handleResetPassword}
        isSubmitting={isSaving}
      />
    </section>
  );
}
