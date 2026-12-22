'use client';

import { ArrowRight, Building2, LayoutDashboard, Plus, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AdminOverviewCharts } from '@/components/admin/admin-overview-charts';
import { AdminUsersTable } from '@/components/admin/admin-users-table';
import { AdminBusinessesGrid } from '@/components/admin/admin-businesses-grid';
import { CreateAdminUserDialog } from '@/components/admin/create-admin-user-dialog';
import { EditAdminUserDialog } from '@/components/admin/edit-admin-user-dialog';
import { ResetAdminUserPasswordDialog } from '@/components/admin/reset-admin-user-password-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  createAdminUser,
  deleteAdminWorkspace,
  transferAdminUserWorkspace,
  updateAdminUserWorkspaceRole,
  deleteAdminUser,
  listAdminBusinesses,
  listAdminUsers,
  listAdminWorkspaceOptions,
  resetAdminUserPassword,
  startAdminBusinessSession,
  updateAdminUser,
} from '@/lib/api/admin';
import { HttpClientError } from '@/lib/api/errors';
import { ROUTES } from '@/lib/constants/routes';
import { useAuthStore } from '@/lib/stores/auth-store';
import type {
  AdminUser,
  AdminBusinessSummary,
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
  const [businesses, setBusinesses] = useState<AdminBusinessSummary[]>([]);
  const [workspaceOptions, setWorkspaceOptions] = useState<AdminWorkspaceOption[]>([]);
  const [activeTab, setActiveTab] = useState<'overview' | 'businesses' | 'users'>('overview');
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingWorkspaceId, setDeletingWorkspaceId] = useState<string | null>(null);
  const [pendingWorkspaceDeletion, setPendingWorkspaceDeletion] =
    useState<AdminBusinessSummary | null>(null);
  const [switchingBusinessId, setSwitchingBusinessId] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [resettingUser, setResettingUser] = useState<AdminUser | null>(null);
  const startWorkspaceSession = useAuthStore((state) => state.startWorkspaceSession);

  useEffect(() => {
    if (currentUser && !currentUser.isSuperAdmin) {
      router.replace(ROUTES.dashboard.root);
    }
  }, [currentUser, router]);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);

    try {
      const [usersResult, workspacesResult, businessesResult] = await Promise.all([
        listAdminUsers(),
        listAdminWorkspaceOptions(),
        listAdminBusinesses(),
      ]);
      setUsers(usersResult);
      setWorkspaceOptions(workspacesResult);
      setBusinesses(businessesResult);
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
          ? 'Business and data transferred.'
          : 'User moved to ' + (targetName ?? 'the selected business') + '.',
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
      toast.success('Business role updated.');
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

  const handleDeleteWorkspace = (business: AdminBusinessSummary) => {
    setPendingWorkspaceDeletion(business);
  };

  const confirmDeleteWorkspace = async () => {
    if (!pendingWorkspaceDeletion) return;

    const business = pendingWorkspaceDeletion;
    setDeletingWorkspaceId(business.id);
    try {
      const result = await deleteAdminWorkspace(business.id);
      if (result.storageCleanupFailed) {
        toast.warning(
          `${business.name} was deleted, but uploaded image files could not be removed.`,
        );
      } else {
        toast.success(`${business.name} and its business data were deleted.`);
      }
      setPendingWorkspaceDeletion(null);
      await loadUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setDeletingWorkspaceId(null);
    }
  };

  const handleLoginAsBusiness = async (business: AdminBusinessSummary) => {
    setSwitchingBusinessId(business.id);
    try {
      const session = await startAdminBusinessSession(business.id);
      startWorkspaceSession(session);
      toast.success(`Opened ${business.name} as Super Admin.`);
      router.replace(ROUTES.dashboard.root);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setSwitchingBusinessId(null);
    }
  };

  const recentBusinesses = [...businesses]
    .sort((left, right) => {
      const leftDate = left.createdAt ? new Date(left.createdAt).getTime() : 0;
      const rightDate = right.createdAt ? new Date(right.createdAt).getTime() : 0;
      return rightDate - leftDate;
    })
    .slice(0, 5);

  const businessMemberships = businesses.reduce((total, business) => total + business.memberCount, 0);
  const activeUsers = users.filter((user) => user.status === 'active').length;

  const tabClass = (isActive: boolean) =>
    isActive
      ? 'bg-primary text-primary-foreground shadow-sm'
      : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground';

  return (
    <section className="space-y-6 text-foreground">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">Super Admin</h2>
          <p className="text-sm text-muted-foreground">
            Platform overview and access management across all businesses.
          </p>
        </div>
        {activeTab === 'users' ? (
          <Button onClick={() => setIsCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Create User
          </Button>
        ) : null}
      </div>

      <nav aria-label="Super Admin sections" className="flex flex-wrap gap-2 border-b border-border pb-3">
        <Button
          type="button"
          variant="outline"
          className={tabClass(activeTab === 'overview')}
          aria-current={activeTab === 'overview' ? 'page' : undefined}
          onClick={() => setActiveTab('overview')}
        >
          <LayoutDashboard className="mr-2 h-4 w-4" />
          Dashboard
        </Button>
        <Button
          type="button"
          variant="outline"
          className={tabClass(activeTab === 'businesses')}
          aria-current={activeTab === 'businesses' ? 'page' : undefined}
          onClick={() => setActiveTab('businesses')}
        >
          <Building2 className="mr-2 h-4 w-4" />
          Businesses
          <span className="ml-2 rounded bg-black/10 px-1.5 py-0.5 text-xs">{businesses.length}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={tabClass(activeTab === 'users')}
          aria-current={activeTab === 'users' ? 'page' : undefined}
          onClick={() => setActiveTab('users')}
        >
          <UsersRound className="mr-2 h-4 w-4" />
          Users
          <span className="ml-2 rounded bg-black/10 px-1.5 py-0.5 text-xs">{users.length}</span>
        </Button>
      </nav>

      {activeTab === 'overview' ? (
        <div className="space-y-5">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-lg font-semibold tracking-tight">Platform at a glance</h3>
              <p className="text-sm text-muted-foreground">
                A live view of businesses, accounts, and access across your platform.
              </p>
            </div>
            <p className="mt-1 text-xs text-muted-foreground sm:mt-0">
              {isLoading ? 'Updating platform data…' : 'Current platform totals'}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex min-h-[104px] items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Businesses</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{isLoading ? '—' : businesses.length}</p>
                </div>
                <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
                  <Building2 className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex min-h-[104px] items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Registered users</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{isLoading ? '—' : users.length}</p>
                </div>
                <span className="rounded-xl bg-sky-50 p-2.5 text-sky-600">
                  <UsersRound className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex min-h-[104px] items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Active accounts</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{isLoading ? '—' : activeUsers}</p>
                </div>
                <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-600">
                  <UsersRound className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex min-h-[104px] items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Business memberships</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{isLoading ? '—' : businessMemberships}</p>
                </div>
                <span className="rounded-xl bg-violet-50 p-2.5 text-violet-600">
                  <UsersRound className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
          </div>

          <AdminOverviewCharts users={users} businesses={businesses} isLoading={isLoading} />

          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">Recent businesses</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">Latest businesses added to the platform.</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('businesses')}>
                All businesses <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3" aria-label="Loading recent businesses">
                  {Array.from({ length: 3 }).map((_, index) => (
                    <div key={index} className="h-14 animate-pulse rounded-lg bg-muted" />
                  ))}
                </div>
              ) : recentBusinesses.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  No businesses have been registered yet.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {recentBusinesses.map((business) => (
                    <div key={business.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Building2 className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{business.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {business.ownerName ?? business.ownerEmail ?? 'No owner listed'}
                          <span aria-hidden="true"> · </span>
                          {business.memberCount} {business.memberCount === 1 ? 'user' : 'users'}
                        </p>
                      </div>
                      {business.createdAt ? (
                        <time
                          className="mr-1 text-xs text-muted-foreground"
                          dateTime={business.createdAt}
                        >
                          {new Date(business.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </time>
                      ) : null}
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`${ROUTES.dashboard.admin}/businesses/${business.id}`}>
                          Manage <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : activeTab === 'businesses' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Registered businesses</p>
                  <p className="mt-1 text-2xl font-semibold">{isLoading ? '—' : businesses.length}</p>
                </div>
                <Building2 className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Registered users</p>
                  <p className="mt-1 text-2xl font-semibold">{isLoading ? '—' : users.length}</p>
                </div>
                <UsersRound className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
          </div>
          <Card className="border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">All Businesses</CardTitle>
            </CardHeader>
            <CardContent>
              <AdminBusinessesGrid
                businesses={businesses}
                isLoading={isLoading}
                deletingId={deletingWorkspaceId}
                switchingId={switchingBusinessId}
                onLogin={(business) => void handleLoginAsBusiness(business)}
                onDelete={handleDeleteWorkspace}
              />
            </CardContent>
          </Card>
        </>
      ) : (
        <Card className="border-border bg-card shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">All Users</CardTitle>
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
      )}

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

      <Dialog
        open={Boolean(pendingWorkspaceDeletion)}
        onOpenChange={(open) => {
          if (!open && !deletingWorkspaceId) setPendingWorkspaceDeletion(null);
        }}
      >
        <DialogContent className="border-border bg-card text-card-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this business?</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              This permanently deletes{' '}
              <span className="font-medium text-foreground">
                {pendingWorkspaceDeletion?.name ?? 'this business'}
              </span>
              , its data, and accounts that belong only to this business. Users who also belong to
              other businesses keep their accounts. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingWorkspaceDeletion(null)}
              disabled={Boolean(deletingWorkspaceId)}
            >
              No, keep business
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmDeleteWorkspace()}
              disabled={Boolean(deletingWorkspaceId)}
            >
              {deletingWorkspaceId ? 'Deleting...' : 'Yes, delete business'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
