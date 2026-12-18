'use client';

import { Plus } from 'lucide-react';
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
  createAdminWorkspace,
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
} from '@/lib/types/admin';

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

  const handleCreateWorkspace = async (name: string): Promise<AdminWorkspaceOption> => {
    try {
      const created = await createAdminWorkspace(name);
      setWorkspaceOptions((current) =>
        current.some((workspace) => workspace.id === created.id)
          ? current
          : [...current, created],
      );
      toast.success('Workspace created and selected.');
      return created;
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
      throw error;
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

      <CreateAdminUserDialog
        key={isCreateOpen ? 'create-open' : 'create-closed'}
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        workspaceOptions={workspaceOptions}
        onCreateWorkspace={handleCreateWorkspace}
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
