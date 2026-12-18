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
} from '@/lib/types/admin';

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
    includeData: boolean,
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
  const [includeData, setIncludeData] = useState(false);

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

          <div className="space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3">
              <Label htmlFor="transfer-workspace">Move user to another workspace</Label>
            <p className="text-xs text-amber-200/70">
                Choose the source and destination. You can also bring the source workspace data.
            </p>
            <div className="flex gap-2">
              <select
                id="transfer-workspace"
                className="h-10 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100"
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
              <select
                aria-label="Target workspace"
                className="h-10 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100"
                value={targetWorkspaceId}
                onChange={(event) => setTargetWorkspaceId(event.target.value)}
                disabled={isSubmitting || workspaceOptions.length === 0}
              >
                <option value="">Move to workspace</option>
                {workspaceOptions.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                className="shrink-0 border-amber-700 text-amber-200 hover:bg-amber-950/50"
                disabled={
                  isSubmitting ||
                  !sourceWorkspaceId ||
                  !targetWorkspaceId ||
                  sourceWorkspaceId === targetWorkspaceId
                }
                onClick={() => {
                  const message = includeData
                    ? 'Move this user and all data and members from the source workspace into the selected workspace?'
                    : 'Move this user to the selected workspace and leave the source workspace data where it is?';
                  if (window.confirm(message)) {
                    void onTransferWorkspace(user.id, sourceWorkspaceId, targetWorkspaceId, includeData);
                  }
                }}
              >
                Transfer
              </Button>
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-700 accent-amber-600"
                checked={includeData}
                onChange={(event) => setIncludeData(event.target.checked)}
                disabled={isSubmitting}
              />
              <span>Also move all records and members from this source workspace.</span>
            </label>
            {sourceWorkspaces.length === 0 ? (
              <p className="text-xs text-zinc-500">This user has no other workspace to transfer.</p>
            ) : null}
          </div>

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
