'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { WorkspaceRole } from '@/lib/types/admin';
import { AccessControlPanel } from '@/components/settings/access-control-panel';
import { ALL_PERMISSIONS_WILDCARD } from '@/lib/constants/permissions';
import type { WorkspaceDataAccess } from '@/lib/types/team';

export interface AddBusinessUserInput {
  fullName: string;
  email: string;
  password: string;
  workspaceRole: WorkspaceRole;
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
}

interface AddBusinessUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessName: string;
  isSubmitting: boolean;
  onSubmit: (input: AddBusinessUserInput) => Promise<void>;
}

const EMPTY_FORM = {
  fullName: '',
  email: '',
  password: '',
  workspaceRole: 'member' as WorkspaceRole,
};

const DATA_ACCESS_OPTIONS = [
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'senderAccounts', label: 'Sender accounts' },
  { key: 'templates', label: 'Templates' },
  { key: 'warmup', label: 'Warm-up' },
  { key: 'inbox', label: 'Inbox' },
  { key: 'segments', label: 'Segments' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'emailVerifier', label: 'Email verifier' },
  { key: 'history', label: 'History' },
] as const;

const DEFAULT_DATA_ACCESS: WorkspaceDataAccess = {
  campaigns: 'own',
  contacts: 'all',
  senderAccounts: 'all',
  templates: 'all',
  warmup: 'all',
  inbox: 'all',
  segments: 'all',
  analytics: 'all',
  emailVerifier: 'all',
  history: 'all',
};

export function AddBusinessUserDialog({
  open,
  onOpenChange,
  businessName,
  isSubmitting,
  onSubmit,
}: AddBusinessUserDialogProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [fullAccess, setFullAccess] = useState(true);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [dataAccess, setDataAccess] = useState<WorkspaceDataAccess>(DEFAULT_DATA_ACCESS);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSubmit({
      fullName: form.fullName.trim(),
      email: form.email.trim().toLowerCase(),
      password: form.password,
      workspaceRole: form.workspaceRole,
      permissions: fullAccess ? [ALL_PERMISSIONS_WILDCARD] : permissions,
      dataAccess,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] min-w-0 flex-col overflow-hidden p-4 sm:h-[90dvh] sm:max-h-[90dvh] sm:max-w-4xl sm:p-6">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>Add a business user</DialogTitle>
          <DialogDescription>
            Create a sign-in for {businessName} and choose their role.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
            <div className="space-y-2">
              <Label htmlFor="business-user-name">Full name</Label>
              <Input
                id="business-user-name"
                autoComplete="name"
                required
                minLength={2}
                maxLength={120}
                value={form.fullName}
                onChange={(event) =>
                  setForm((current) => ({ ...current, fullName: event.target.value }))
                }
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="business-user-email">Email</Label>
              <Input
                id="business-user-email"
                type="email"
                autoComplete="email"
                required
                value={form.email}
                onChange={(event) =>
                  setForm((current) => ({ ...current, email: event.target.value }))
                }
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="business-user-password">Temporary password</Label>
              <Input
                id="business-user-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={120}
                value={form.password}
                onChange={(event) =>
                  setForm((current) => ({ ...current, password: event.target.value }))
                }
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="business-user-role">Business role</Label>
              <select
                id="business-user-role"
                className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                value={form.workspaceRole}
                onChange={(event) => {
                  const workspaceRole = event.target.value as WorkspaceRole;
                  setForm((current) => ({ ...current, workspaceRole }));
                  setDataAccess((current) => ({
                    ...current,
                    campaigns: workspaceRole === 'member' ? 'own' : 'all',
                  }));
                }}
                disabled={isSubmitting}
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
            </div>

            <AccessControlPanel
              fullAccess={fullAccess}
              onFullAccessChange={setFullAccess}
              permissions={permissions}
              onPermissionsChange={setPermissions}
              dataAccess={dataAccess}
              onDataAccessChange={setDataAccess}
              dataAccessOptions={DATA_ACCESS_OPTIONS}
              disabled={isSubmitting}
            />
          </div>

          <DialogFooter className="mt-4 shrink-0 border-t border-border bg-card pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Adding user...' : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
