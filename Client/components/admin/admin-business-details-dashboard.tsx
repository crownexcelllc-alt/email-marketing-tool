'use client';

import Link from 'next/link';
import { ArrowLeft, Building2, LogIn, Mail, Pencil, UserPlus, UsersRound } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AddBusinessUserDialog, type AddBusinessUserInput } from '@/components/admin/add-business-user-dialog';
import {
  EditBusinessUserAccessDialog,
  type UpdateBusinessUserAccessInput,
} from '@/components/admin/edit-business-user-access-dialog';
import {
  createAdminUser,
  getAdminBusiness,
  startAdminBusinessSession,
  startAdminBusinessUserSession,
  updateAdminUserWorkspaceRole,
} from '@/lib/api/admin';
import { HttpClientError } from '@/lib/api/errors';
import { ROUTES } from '@/lib/constants/routes';
import { useAuthStore } from '@/lib/stores/auth-store';
import type { AdminBusinessDetails } from '@/lib/types/admin';
import type { AdminBusinessUser } from '@/lib/types/admin';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError || error instanceof Error) return error.message;
  return 'Unable to load business details.';
}

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function SettingValue({ label, value }: { label: string; value: string | number | boolean }) {
  const displayValue = typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : value;
  return (
    <div className="min-w-0">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="truncate text-sm text-zinc-200">{displayValue || 'Not configured'}</p>
    </div>
  );
}

export function AdminBusinessDetailsDashboard({ businessId }: { businessId: string }) {
  const router = useRouter();
  const currentUser = useAuthStore((state) => state.user);
  const startWorkspaceSession = useAuthStore((state) => state.startWorkspaceSession);
  const [business, setBusiness] = useState<AdminBusinessDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [loggingInUserId, setLoggingInUserId] = useState<string | null>(null);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [addUserDialogKey, setAddUserDialogKey] = useState(0);
  const [editingUser, setEditingUser] = useState<AdminBusinessUser | null>(null);
  const [isSavingUserAccess, setIsSavingUserAccess] = useState(false);

  const loadBusiness = useCallback(async () => {
    setIsLoading(true);
    try {
      setBusiness(await getAdminBusiness(businessId));
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    void loadBusiness();
  }, [loadBusiness]);

  useEffect(() => {
    if (currentUser && !currentUser.isSuperAdmin) {
      router.replace(ROUTES.dashboard.root);
    }
  }, [currentUser, router]);

  const handleLogin = async () => {
    if (!business) return;
    setIsStartingSession(true);
    try {
      const session = await startAdminBusinessSession(business.id);
      startWorkspaceSession(session);
      toast.success(`Opened ${business.name} as Super Admin.`);
      router.replace(ROUTES.dashboard.root);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsStartingSession(false);
    }
  };

  const handleLoginAsUser = async (userId: string) => {
    if (!business) return;

    const user = business.users.find((member) => member.id === userId);
    if (!user || user.status === 'disabled') return;

    setLoggingInUserId(userId);
    try {
      const session = await startAdminBusinessUserSession(business.id, userId);
      startWorkspaceSession(session);
      toast.success(`Opened ${user.fullName}'s view in ${business.name}.`);
      router.replace(ROUTES.dashboard.root);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setLoggingInUserId(null);
    }
  };

  const handleAddUser = async (input: AddBusinessUserInput) => {
    if (!business) return;

    setIsAddingUser(true);
    try {
      await createAdminUser({
        fullName: input.fullName,
        email: input.email,
        password: input.password,
        workspaceId: business.id,
        workspaceRole: input.workspaceRole,
        permissions: input.permissions,
        dataAccess: input.dataAccess,
      });
      setIsAddUserOpen(false);
      setAddUserDialogKey((key) => key + 1);
      toast.success(`Added ${input.fullName} to ${business.name}.`);

      try {
        setBusiness(await getAdminBusiness(businessId));
      } catch (error: unknown) {
        toast.error(`User added. Reload business details to see the updated list. ${getErrorMessage(error)}`);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsAddingUser(false);
    }
  };

  const handleUpdateUserAccess = async (
    userId: string,
    input: UpdateBusinessUserAccessInput,
  ) => {
    if (!business) return;

    const user = business.users.find((member) => member.id === userId);
    if (!user) return;

    setIsSavingUserAccess(true);
    try {
      await updateAdminUserWorkspaceRole(
        userId,
        business.id,
        user.role,
        input.dataAccess,
        input.permissions,
      );
      setEditingUser(null);
      toast.success(`Access updated for ${user.fullName}.`);

      try {
        setBusiness(await getAdminBusiness(businessId));
      } catch (error: unknown) {
        toast.error(`Access saved. Reload business details to see the updated values. ${getErrorMessage(error)}`);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSavingUserAccess(false);
    }
  };

  if (!currentUser?.isSuperAdmin) return null;

  if (isLoading) {
    return (
      <section className="space-y-5">
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-56 w-full" />
      </section>
    );
  }

  if (!business) {
    return (
      <section className="space-y-4">
        <Button variant="outline" asChild>
          <Link href={ROUTES.dashboard.admin}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to All Businesses
          </Link>
        </Button>
        <p className="text-sm text-zinc-500">Business details could not be loaded.</p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Button variant="ghost" size="sm" className="mb-2 -ml-2 text-zinc-400" asChild>
            <Link href={ROUTES.dashboard.admin}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              All Businesses
            </Link>
          </Button>
          <h2 className="flex items-center gap-2 truncate text-xl font-semibold text-zinc-100">
            <Building2 className="h-5 w-5 shrink-0 text-zinc-400" />
            {business.name}
          </h2>
          <p className="mt-1 text-sm text-zinc-400">Business details, users, and settings.</p>
        </div>
        <Button type="button" disabled={isStartingSession} onClick={() => void handleLogin()}>
          <LogIn className="mr-2 h-4 w-4" />
          {isStartingSession ? 'Opening business...' : 'Login as Super Admin'}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardContent className="p-5">
            <p className="text-xs text-zinc-500">Business owner</p>
            <p className="mt-1 truncate text-sm font-medium">{business.ownerName ?? 'Not listed'}</p>
            <p className="truncate text-xs text-zinc-500">{business.ownerEmail ?? '—'}</p>
          </CardContent>
        </Card>
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardContent className="p-5">
            <p className="text-xs text-zinc-500">Registered</p>
            <p className="mt-1 text-sm font-medium">{formatDate(business.createdAt)}</p>
          </CardContent>
        </Card>
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs text-zinc-500">Business users</p>
              <p className="mt-1 text-sm font-medium">{business.users.length}</p>
            </div>
            <UsersRound className="h-5 w-5 text-zinc-500" />
          </CardContent>
        </Card>
      </div>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">Business Users</CardTitle>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setAddUserDialogKey((key) => key + 1);
              setIsAddUserOpen(true);
            }}
          >
            <UserPlus className="mr-2 h-4 w-4" />
            Add user
          </Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {business.users.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-zinc-500">
                      No users are assigned to this business.
                    </TableCell>
                  </TableRow>
                ) : (
                  business.users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell>
                        <p className="text-sm font-medium text-zinc-100">{user.fullName}</p>
                        <p className="flex items-center gap-1 text-xs text-zinc-500">
                          <Mail className="h-3 w-3" />
                          {user.email}
                        </p>
                      </TableCell>
                      <TableCell className="text-sm capitalize text-zinc-300">
                        {user.isSuperAdmin ? 'Super Admin' : user.role}
                      </TableCell>
                      <TableCell>
                        <Badge variant={user.status === 'active' ? 'success' : 'danger'}>
                          {user.status === 'active' ? 'Active' : 'Disabled'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-zinc-400">
                        {formatDate(user.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          {!user.isSuperAdmin ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                              onClick={() => setEditingUser(user)}
                              aria-label={`Edit access for ${user.fullName}`}
                              title={`Edit ${user.fullName}'s page and record access`}
                            >
                              <Pencil className="mr-1.5 h-3.5 w-3.5" />
                              Edit access
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            disabled={user.status === 'disabled' || loggingInUserId === user.id}
                            title={
                              user.status === 'disabled'
                                ? 'Disabled users cannot be opened'
                                : `Open ${user.fullName}'s portal view`
                            }
                            onClick={() => void handleLoginAsUser(user.id)}
                          >
                            <LogIn className="mr-1.5 h-3.5 w-3.5" />
                            {loggingInUserId === user.id ? 'Opening...' : 'Login'}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Business Settings</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          <SettingValue label="Profile name" value={business.settings.profile.fullName || 'Not configured'} />
          <SettingValue label="Profile email" value={business.settings.profile.email || 'Not configured'} />
          <SettingValue label="Time zone" value={business.settings.profile.timezone} />
          <SettingValue label="SMTP provider" value={business.settings.smtp.providerType || 'Not configured'} />
          <SettingValue label="Default sender name" value={business.settings.smtp.defaultFromName || 'Not configured'} />
          <SettingValue label="Default sender" value={business.settings.smtp.defaultFromEmail || 'Not configured'} />
          <SettingValue label="Reply-to email" value={business.settings.smtp.replyToEmail || 'Not configured'} />
          <SettingValue label="Reply tracking" value={business.settings.smtp.trackReplies} />
          <SettingValue label="WhatsApp account" value={business.settings.whatsapp.businessAccountId || 'Not configured'} />
          <SettingValue label="WhatsApp phone ID" value={business.settings.whatsapp.phoneNumberId || 'Not configured'} />
          <SettingValue label="WhatsApp language" value={business.settings.whatsapp.defaultLanguage} />
          <SettingValue label="Webhook verification" value={business.settings.whatsapp.webhookConfigured} />
          <SettingValue label="Daily sending limit" value={business.settings.sendingLimits.dailyLimit} />
          <SettingValue label="Hourly sending limit" value={business.settings.sendingLimits.hourlyLimit} />
          <SettingValue label="Respect sender limits" value={business.settings.sendingLimits.respectSenderLimits} />
          <SettingValue label="Open tracking" value={business.settings.tracking.trackOpens} />
          <SettingValue label="Click tracking" value={business.settings.tracking.trackClicks} />
          <SettingValue label="UTM tagging" value={business.settings.tracking.appendUtm} />
          <SettingValue label="UTM source" value={business.settings.tracking.utmSource} />
          <SettingValue label="UTM medium" value={business.settings.tracking.utmMedium} />
        </CardContent>
      </Card>

      <AddBusinessUserDialog
        key={addUserDialogKey}
        open={isAddUserOpen}
        onOpenChange={setIsAddUserOpen}
        businessName={business.name}
        isSubmitting={isAddingUser}
        onSubmit={handleAddUser}
      />
      {editingUser ? (
        <EditBusinessUserAccessDialog
          key={editingUser.id}
          open
          onOpenChange={(open) => !open && setEditingUser(null)}
          businessName={business.name}
          user={editingUser}
          isSubmitting={isSavingUserAccess}
          onSubmit={handleUpdateUserAccess}
        />
      ) : null}
    </section>
  );
}
