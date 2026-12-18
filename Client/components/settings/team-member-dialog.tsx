'use client';

import { useState } from 'react';
import { TeamPermissionPicker } from '@/components/settings/team-permission-picker';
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
import { ALL_PERMISSIONS_WILDCARD } from '@/lib/constants/permissions';
import type {
  AddTeamMemberInput,
  TeamMember,
  UpdateTeamMemberInput,
  WorkspaceDataAccess,
  WorkspaceDataScope,
} from '@/lib/types/team';

const DATA_ACCESS_OPTIONS = [
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'senderAccounts', label: 'Sender emails' },
  { key: 'templates', label: 'Templates' },
] as const;

function defaultDataAccess(role: 'admin' | 'member'): WorkspaceDataAccess {
  return {
    campaigns: role === 'member' ? 'own' : 'all',
    contacts: 'all',
    senderAccounts: 'all',
    templates: 'all',
  };
}

interface TeamMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a new member. */
  member: TeamMember | null;
  canAssignAdmin: boolean;
  isSubmitting: boolean;
  onAdd: (input: AddTeamMemberInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateTeamMemberInput) => Promise<void>;
}

export function TeamMemberDialog({
  open,
  onOpenChange,
  member,
  canAssignAdmin,
  isSubmitting,
  onAdd,
  onUpdate,
}: TeamMemberDialogProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>(
    member?.role === 'admin' ? 'admin' : 'member',
  );
  const [dataAccess, setDataAccess] = useState<WorkspaceDataAccess>(
    member?.dataAccess ?? defaultDataAccess(member?.role === 'admin' ? 'admin' : 'member'),
  );
  const [fullAccess, setFullAccess] = useState(
    member ? member.permissions.includes(ALL_PERMISSIONS_WILDCARD) : true,
  );
  const [permissions, setPermissions] = useState<string[]>(
    member?.permissions.filter((p) => p !== ALL_PERMISSIONS_WILDCARD) ?? [],
  );
  const [isDisabled, setIsDisabled] = useState(member?.status === 'disabled');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!fullAccess && permissions.length === 0) {
      setError('Pick at least one feature, or give full access.');
      return;
    }

    const chosenPermissions = fullAccess ? [ALL_PERMISSIONS_WILDCARD] : permissions;

    if (member) {
      await onUpdate(member.id, {
        role,
        permissions: chosenPermissions,
        dataAccess,
        status: isDisabled ? 'disabled' : 'active',
      });
      return;
    }

    await onAdd({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      role,
      permissions: chosenPermissions,
      dataAccess,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{member ? 'Edit Team Member' : 'Add Team Member'}</DialogTitle>
          <DialogDescription>
            {member
              ? member.email
              : 'Create a login for a teammate. They will work inside this workspace.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!member ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="team-fullName">Full Name</Label>
                <Input
                  id="team-fullName"
                  required
                  minLength={2}
                  className="border-zinc-800 bg-zinc-900 text-zinc-100"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="team-email">Email</Label>
                <Input
                  id="team-email"
                  type="email"
                  required
                  className="border-zinc-800 bg-zinc-900 text-zinc-100"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="team-password">Password</Label>
                <Input
                  id="team-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="border-zinc-800 bg-zinc-900 text-zinc-100"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <p className="text-xs text-zinc-500">At least 8 characters. Share it with them.</p>
              </div>
            </>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="team-role">Role</Label>
            <select
              id="team-role"
              className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100"
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'member')}
            >
              <option value="member">Member — uses the features you allow</option>
              {canAssignAdmin || role === 'admin' ? (
                <option value="admin">Admin — can also manage the team</option>
              ) : null}
            </select>
          </div>

          <TeamPermissionPicker
            fullAccess={fullAccess}
            onFullAccessChange={setFullAccess}
            permissions={permissions}
            onPermissionsChange={setPermissions}
          />

          <div className="space-y-2 rounded-lg border border-border bg-muted/50 p-3">
            <div>
              <Label>Data visibility</Label>
              <p className="text-xs text-muted-foreground">
                Choose whether they see their own records or all records in this workspace.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {DATA_ACCESS_OPTIONS.map(({ key, label }) => (
                <div key={key} className="space-y-1">
                  <Label htmlFor={'team-data-' + key} className="text-xs text-muted-foreground">
                    {label}
                  </Label>
                  <select
                    id={'team-data-' + key}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    value={dataAccess[key]}
                    onChange={(event) =>
                      setDataAccess((current) => ({
                        ...current,
                        [key]: event.target.value as WorkspaceDataScope,
                      }))
                    }
                    disabled={isSubmitting}
                  >
                    <option value="own">Own only</option>
                    <option value="all">All workspace data</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          {member ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-rose-600"
                checked={isDisabled}
                onChange={(e) => setIsDisabled(e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium text-zinc-100">Disable access</span>
                <span className="block text-xs text-zinc-500">
                  Blocks their login immediately without removing them.
                </span>
              </span>
            </label>
          ) : null}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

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
              {isSubmitting ? 'Saving...' : member ? 'Save Changes' : 'Add Member'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
