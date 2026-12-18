'use client';

import { useState } from 'react';
import { Eye, EyeOff, Plus } from 'lucide-react';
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
import { PERMISSION_OPTIONS } from '@/lib/constants/permissions';
import type { AdminWorkspaceOption, CreateAdminUserInput } from '@/lib/types/admin';

interface CreateAdminUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceOptions: AdminWorkspaceOption[];
  onCreateWorkspace: (name: string) => Promise<AdminWorkspaceOption>;
  onSubmit: (input: CreateAdminUserInput) => Promise<void>;
  isSubmitting: boolean;
}

const EMPTY_FORM = {
  fullName: '',
  email: '',
  password: '',
  isSuperAdmin: false,
  permissions: [] as string[],
  workspaceId: '',
  workspaceRole: 'member' as const,
};

export function CreateAdminUserDialog({
  open,
  onOpenChange,
  workspaceOptions,
  onCreateWorkspace,
  onSubmit,
  isSubmitting,
}: CreateAdminUserDialogProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [isWorkspaceFormOpen, setIsWorkspaceFormOpen] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);

  const togglePermission = (value: string) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(value)
        ? prev.permissions.filter((p) => p !== value)
        : [...prev.permissions, value],
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!form.workspaceId) {
      return;
    }

    await onSubmit({
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      password: form.password,
      isSuperAdmin: form.isSuperAdmin,
      permissions: form.isSuperAdmin ? undefined : form.permissions,
      workspaceId: form.workspaceId || undefined,
      workspaceRole: form.workspaceId ? form.workspaceRole : undefined,
    });
  };

  const handleCreateWorkspace = async () => {
    const name = workspaceName.trim();
    if (name.length < 2 || isCreatingWorkspace) return;

    setIsCreatingWorkspace(true);
    try {
      const created = await onCreateWorkspace(name);
      setForm((prev) => ({ ...prev, workspaceId: created.id }));
      setWorkspaceName('');
      setIsWorkspaceFormOpen(false);
    } catch {
      // The dashboard reports the request failure; preserve the entered name.
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create User</DialogTitle>
          <DialogDescription>
            Add a new account and control what it can access.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="fullName">Full Name</Label>
            <Input
              id="fullName"
              required
              className="border-zinc-800 bg-zinc-900 text-zinc-100"
              value={form.fullName}
              onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              className="border-zinc-800 bg-zinc-900 text-zinc-100"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                className="border-zinc-800 bg-zinc-900 pr-10 text-zinc-100"
                value={form.password}
                onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="workspaceId">Attach to Workspace</Label>
              <div className="flex gap-2">
                <select
                  id="workspaceId"
                  className="h-10 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100"
                  value={form.workspaceId}
                  onChange={(e) => setForm((prev) => ({ ...prev, workspaceId: e.target.value }))}
                >
                  <option value="">Select a workspace</option>
                  {workspaceOptions.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-10 shrink-0 border-zinc-700 p-0 text-zinc-200 hover:bg-zinc-800"
                  title="Create workspace"
                  aria-label="Create workspace"
                  onClick={() => setIsWorkspaceFormOpen((open) => !open)}
                  disabled={isSubmitting || isCreatingWorkspace}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {isWorkspaceFormOpen ? (
                <div className="flex gap-2">
                  <Input
                    autoFocus
                    value={workspaceName}
                    onChange={(event) => setWorkspaceName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleCreateWorkspace();
                      }
                    }}
                    placeholder="Workspace name"
                    aria-label="Workspace name"
                    minLength={2}
                    maxLength={120}
                    disabled={isCreatingWorkspace}
                  />
                  <Button
                    type="button"
                    onClick={() => void handleCreateWorkspace()}
                    disabled={workspaceName.trim().length < 2 || isCreatingWorkspace}
                    className="shrink-0"
                  >
                    {isCreatingWorkspace ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="workspaceRole">Workspace Role</Label>
              <select
                id="workspaceRole"
                className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 disabled:opacity-50"
                value={form.workspaceRole}
                disabled={!form.workspaceId}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    workspaceRole: e.target.value as typeof prev.workspaceRole,
                  }))
                }
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-emerald-600"
              checked={form.isSuperAdmin}
              onChange={(e) => setForm((prev) => ({ ...prev, isSuperAdmin: e.target.checked }))}
            />
            <span>
              <span className="block text-sm font-medium text-zinc-100">Super Admin</span>
              <span className="block text-xs text-zinc-500">
                Full, unrestricted control over every account, workspace, and feature.
              </span>
            </span>
          </label>

          {!form.isSuperAdmin ? (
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
                      checked={form.permissions.includes(option.value)}
                      onChange={() => togglePermission(option.value)}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </div>
          ) : null}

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
            <Button type="submit" disabled={isSubmitting || isCreatingWorkspace || !form.workspaceId}>
              {isSubmitting ? 'Creating...' : 'Create User'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
