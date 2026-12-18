'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ALL_PERMISSIONS_WILDCARD, PERMISSION_OPTIONS } from '@/lib/constants/permissions';
import type {
  AdminUser,
  AdminWorkspaceOption,
  UpdateAdminUserInput,
  WorkspaceRole,
} from '@/lib/types/admin';
import type { WorkspaceDataAccess, WorkspaceDataScope } from '@/lib/types/team';

const DATA_ACCESS_OPTIONS = [
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'senderAccounts', label: 'Sender emails' },
  { key: 'templates', label: 'Templates' },
] as const;

interface EditAdminUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: AdminUser | null;
  isSelf: boolean;
  onSubmit: (userId: string, input: UpdateAdminUserInput) => Promise<void>;
  workspaceOptions: AdminWorkspaceOption[];
  currentWorkspaceId?: string;
  onTransferWorkspace: (
    userId: string,
    sourceWorkspaceId: string,
    targetWorkspaceId: string,
    targetRole: WorkspaceRole,
    includeData: boolean,
  ) => Promise<void>;
  onUpdateWorkspaceRole: (
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
    dataAccess: WorkspaceDataAccess,
  ) => Promise<void>;
  isSubmitting: boolean;
}

export function EditAdminUserDialog({
  open,
  onOpenChange,
  user,
  isSelf,
  onSubmit,
  workspaceOptions,
  currentWorkspaceId,
  onTransferWorkspace,
  onUpdateWorkspaceRole,
  isSubmitting,
}: EditAdminUserDialogProps) {
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [isSuperAdmin, setIsSuperAdmin] = useState(user?.isSuperAdmin ?? false);
  const [permissions, setPermissions] = useState<string[]>(
    user?.permissions.filter((p) => p !== ALL_PERMISSIONS_WILDCARD) ?? [],
  );
  const [isDisabled, setIsDisabled] = useState(user?.status === 'disabled');
  const [sourceWorkspaceId, setSourceWorkspaceId] = useState(
    user?.workspaces.find((workspace) => workspace.workspaceId !== currentWorkspaceId)
      ?.workspaceId ?? '',
  );
  const [targetWorkspaceId, setTargetWorkspaceId] = useState(currentWorkspaceId ?? '');
  const [targetRole, setTargetRole] = useState<WorkspaceRole>('member');
  const [includeData, setIncludeData] = useState(false);
  const [workspaceRoles, setWorkspaceRoles] = useState<Record<string, WorkspaceRole>>(() =>
    Object.fromEntries(
      (user?.workspaces ?? []).map((workspace) => [workspace.workspaceId, workspace.role]),
    ),
  );
  const [workspaceDataAccess, setWorkspaceDataAccess] = useState<
    Record<string, WorkspaceDataAccess>
  >(() =>
    Object.fromEntries(
      (user?.workspaces ?? []).map((workspace) => [workspace.workspaceId, workspace.dataAccess]),
    ),
  );

  const togglePermission = (value: string) => {
    setPermissions((prev) =>
      prev.includes(value) ? prev.filter((p) => p !== value) : [...prev, value],
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    await onSubmit(user.id, {
      fullName: fullName.trim(),
      isSuperAdmin,
      permissions: isSuperAdmin ? [ALL_PERMISSIONS_WILDCARD] : permissions,
      status: isDisabled ? 'disabled' : 'active',
    });
  };

  if (!user) return null;

  const sourceWorkspaces = user.workspaces;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit User</DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-fullName">Full Name</Label>
            <Input
              id="edit-fullName"
              required
              className="border-zinc-800 bg-zinc-900 text-zinc-100"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>

          <label
            className={`flex items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 ${isSelf ? 'opacity-50' : 'cursor-pointer'}`}
          >
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-emerald-600"
              checked={isSuperAdmin}
              disabled={isSelf}
              onChange={(e) => setIsSuperAdmin(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-zinc-100">Super Admin</span>
              <span className="block text-xs text-zinc-500">
                {isSelf
                  ? "You can't remove your own Super Admin access."
                  : 'Full, unrestricted control over every account, workspace, and feature.'}
              </span>
            </span>
          </label>

          {!isSuperAdmin ? (
            <div className="space-y-2">
              <Label>Permissions</Label>
              <p className="text-xs text-zinc-500">
                Leave all unchecked to grant unrestricted access (default behavior).
              </p>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                {PERMISSION_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-zinc-700 accent-emerald-600"
                      checked={permissions.includes(option.value)}
                      onChange={() => togglePermission(option.value)}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <section className="space-y-3 rounded-lg border border-border bg-muted/50 p-3">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-foreground">Workspace roles</h3>
              <p className="text-xs text-muted-foreground">
                Change this user’s access level in any workspace they already belong to.
              </p>
            </div>
            {sourceWorkspaces.length === 0 ? (
              <p className="text-sm text-muted-foreground">This user has no workspace memberships.</p>
            ) : (
              <div className="space-y-2">
                {sourceWorkspaces.map((workspace) => (
                  <div
                    key={workspace.workspaceId}
                    className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {workspace.workspaceName}
                      </p>
                      <p className="text-xs text-muted-foreground">Current role: {workspace.role}</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:items-end">
                      <select
                        aria-label={'Role for ' + workspace.workspaceName}
                        className="h-9 min-w-40 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                        value={workspaceRoles[workspace.workspaceId] ?? workspace.role}
                        onChange={(event) =>
                          setWorkspaceRoles((roles) => ({
                            ...roles,
                            [workspace.workspaceId]: event.target.value as WorkspaceRole,
                          }))
                        }
                        disabled={isSubmitting}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Owner</option>
                      </select>
                      <div className="grid w-full gap-2 sm:grid-cols-2">
                        {DATA_ACCESS_OPTIONS.map(({ key, label }) => (
                          <label key={key} className="space-y-1 text-xs text-muted-foreground">
                            <span className="block">{label}</span>
                            <select
                              aria-label={label + ' visibility for ' + workspace.workspaceName}
                              className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                              value={workspaceDataAccess[workspace.workspaceId]?.[key] ?? 'all'}
                              onChange={(event) =>
                                setWorkspaceDataAccess((accessByWorkspace) => ({
                                  ...accessByWorkspace,
                                  [workspace.workspaceId]: {
                                    ...accessByWorkspace[workspace.workspaceId],
                                    [key]: event.target.value as WorkspaceDataScope,
                                  },
                                }))
                              }
                              disabled={isSubmitting}
                            >
                              <option value="own">Own only</option>
                              <option value="all">All workspace data</option>
                            </select>
                          </label>
                        ))}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          isSubmitting ||
                          (workspaceRoles[workspace.workspaceId] ?? workspace.role) ===
                            workspace.role &&
                            JSON.stringify(workspaceDataAccess[workspace.workspaceId]) ===
                              JSON.stringify(workspace.dataAccess)
                        }
                        onClick={() =>
                          void onUpdateWorkspaceRole(
                            user.id,
                            workspace.workspaceId,
                            workspaceRoles[workspace.workspaceId] ?? workspace.role,
                            workspaceDataAccess[workspace.workspaceId] ?? workspace.dataAccess,
                          )
                        }
                      >
                        Save workspace access
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-lg border border-border bg-muted/50 p-3">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-foreground">Move user to another workspace</h3>
              <p className="text-xs text-muted-foreground">
                Choose the source, destination, and the user’s role in the destination.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="transfer-workspace" className="text-xs text-muted-foreground">
                  From
                </Label>
                <select
                  id="transfer-workspace"
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  value={sourceWorkspaceId}
                  onChange={(event) => setSourceWorkspaceId(event.target.value)}
                  disabled={isSubmitting || sourceWorkspaces.length === 0}
                >
                  <option value="">Select source workspace</option>
                  {sourceWorkspaces.map((workspace) => (
                    <option key={workspace.workspaceId} value={workspace.workspaceId}>
                      {workspace.workspaceName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="target-workspace" className="text-xs text-muted-foreground">
                  To
                </Label>
                <select
                  id="target-workspace"
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  value={targetWorkspaceId}
                  onChange={(event) => setTargetWorkspaceId(event.target.value)}
                  disabled={isSubmitting || workspaceOptions.length === 0}
                >
                  <option value="">Select destination workspace</option>
                  {workspaceOptions.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="target-role" className="text-xs text-muted-foreground">
                  User’s role in destination
                </Label>
                <select
                  id="target-role"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.target.value as WorkspaceRole)}
                  disabled={isSubmitting}
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                className="border-border bg-background text-foreground hover:bg-accent"
                disabled={
                  isSubmitting ||
                  !sourceWorkspaceId ||
                  !targetWorkspaceId ||
                  sourceWorkspaceId === targetWorkspaceId
                }
                onClick={() => {
                  const message = includeData
                    ? 'Move this user and all data and members from the source workspace into the selected workspace? The selected role will apply to this user.'
                    : 'Move this user to the selected workspace and leave the source workspace data where it is?';
                  if (window.confirm(message)) {
                    void onTransferWorkspace(
                      user.id,
                      sourceWorkspaceId,
                      targetWorkspaceId,
                      targetRole,
                      includeData,
                    );
                  }
                }}
              >
                Transfer
              </Button>
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-700 accent-sky-600"
                checked={includeData}
                onChange={(event) => setIncludeData(event.target.checked)}
                disabled={isSubmitting}
              />
              <span>Also move all records and members from this source workspace.</span>
            </label>
            {sourceWorkspaces.length === 0 ? (
              <p className="text-xs text-muted-foreground">This user has no workspace to transfer.</p>
            ) : null}
          </section>

          <label
            className={`flex items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 ${isSelf ? 'opacity-50' : 'cursor-pointer'}`}
          >
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-rose-600"
              checked={isDisabled}
              disabled={isSelf}
              onChange={(e) => setIsDisabled(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-zinc-100">Disable Account</span>
              <span className="block text-xs text-zinc-500">
                {isSelf
                  ? "You can't disable your own account."
                  : 'Blocks login and instantly revokes any active session.'}
              </span>
            </span>
          </label>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
