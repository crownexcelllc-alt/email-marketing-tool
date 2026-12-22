'use client';

import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { TeamMemberDialog } from '@/components/settings/team-member-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { HttpClientError } from '@/lib/api/errors';
import {
  addTeamMember,
  getTeam,
  removeTeamMember,
  renameWorkspace,
  updateTeamMember,
} from '@/lib/api/team';
import {
  ALL_PERMISSIONS_WILDCARD,
  canEditFeature,
  getFeatureAccessLevel,
  PERMISSION_OPTIONS,
} from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import type {
  AddTeamMemberInput,
  Team,
  TeamMember,
  UpdateTeamMemberInput,
} from '@/lib/types/team';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError || error instanceof Error) {
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

function accessLabel(member: TeamMember): string {
  if (
    member.isSuperAdmin ||
    member.permissions.includes(ALL_PERMISSIONS_WILDCARD)
  ) {
    return 'Full access';
  }

  const visibleFeatures = PERMISSION_OPTIONS.flatMap((option) => {
    const access = getFeatureAccessLevel(member.permissions, option.value);
    if (access === 'none') return [];
    return [`${option.label} · ${access === 'view' ? 'view only' : 'view and edit'}`];
  });
  return visibleFeatures.length ? visibleFeatures.join(', ') : 'No feature access';
}

const ROLE_LABELS: Record<TeamMember['role'], string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};

export function TeamSettings() {
  const currentUser = useAuthStore((state) => state.user);

  const [team, setTeam] = useState<Team | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [workspaceName, setWorkspaceName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [dialogState, setDialogState] = useState<{
    open: boolean;
    member: TeamMember | null;
  }>({
    open: false,
    member: null,
  });
  const [dialogNonce, setDialogNonce] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await getTeam();
      setTeam(result);
      setWorkspaceName(result.workspace.name);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  if (isLoading && !team) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!team) {
    return <p className="text-sm text-zinc-400">Unable to load your team.</p>;
  }

  const me = team.members.find((member) => member.id === currentUser?.id);
  const canEditTeam = canEditFeature(currentUser, 'team');
  const canManageTeam = team.canManage && canEditTeam;
  const canAssignAdmin =
    Boolean(currentUser?.isSuperAdmin) || me?.role === 'owner';

  const canManageMember = (member: TeamMember) =>
    canManageTeam &&
    member.id !== currentUser?.id &&
    (member.role !== 'owner' || Boolean(currentUser?.isSuperAdmin)) &&
    !(member.isSuperAdmin && !currentUser?.isSuperAdmin) &&
    !(member.role === 'admin' && !canAssignAdmin);

  const openDialog = (member: TeamMember | null) => {
    setDialogNonce((n) => n + 1);
    setDialogState({ open: true, member });
  };

  const closeDialog = () =>
    setDialogState((prev) => ({ ...prev, open: false }));

  const handleRename = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsRenaming(true);
    try {
      const updated = await renameWorkspace(workspaceName.trim());
      setTeam((prev) => (prev ? { ...prev, workspace: updated } : prev));
      toast.success('Business name saved.');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsRenaming(false);
    }
  };

  const handleAdd = async (input: AddTeamMemberInput) => {
    setIsSaving(true);
    try {
      await addTeamMember(input);
      toast.success(`${input.fullName} was added to the team.`);
      closeDialog();
      await loadTeam();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdate = async (id: string, input: UpdateTeamMemberInput) => {
    setIsSaving(true);
    try {
      await updateTeamMember(id, input);
      toast.success('Team member updated.');
      closeDialog();
      await loadTeam();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (member: TeamMember) => {
    if (
      !window.confirm(
        `Remove ${member.fullName} (${member.email}) from the team?`,
      )
    ) {
      return;
    }

    setRemovingId(member.id);
    try {
      await removeTeamMember(member.id);
      toast.success(`${member.fullName} was removed.`);
      await loadTeam();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {!canEditTeam ? (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          You can view team details, but your account cannot change the business profile or member access.
        </div>
      ) : null}
      <section className="max-w-2xl space-y-3">
        <div>
          <h3 className="text-sm font-medium text-zinc-100">Business Profile</h3>
          <p className="mt-1 text-xs text-zinc-500">
            This name identifies your business across the app.
          </p>
        </div>
        <form onSubmit={handleRename} className="space-y-2">
          <Label htmlFor="business-name">Business Name</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="business-name"
              required
              minLength={2}
              maxLength={120}
              className="border-zinc-800 bg-zinc-900 text-zinc-100"
              value={workspaceName}
              disabled={!canManageTeam}
              onChange={(e) => setWorkspaceName(e.target.value)}
            />
            {canManageTeam ? (
              <Button
                type="submit"
                disabled={
                  isRenaming || workspaceName.trim() === team.workspace.name
                }
              >
                {isRenaming ? 'Saving...' : 'Save Name'}
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="space-y-3 border-t border-zinc-800 pt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-zinc-100">Team Members</p>
            <p className="text-xs text-zinc-500">
              Everyone here works inside this business, limited to the features
              you allow.
            </p>
          </div>
          {canManageTeam ? (
            <Button type="button" onClick={() => openDialog(null)}>
              <Plus className="mr-2 h-4 w-4" />
              Add Member
            </Button>
          ) : null}
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Access</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.members.map((member) => (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div>
                      <p className="font-medium text-zinc-100">
                        {member.fullName}
                        {member.id === currentUser?.id ? (
                          <span className="ml-1 text-xs text-zinc-500">
                            (you)
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-zinc-500">{member.email}</p>
                    </div>
                    {member.isSuperAdmin ? (
                      <Badge variant="warning" className="gap-1">
                        <ShieldCheck className="h-3 w-3" />
                        Super Admin
                      </Badge>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="text-sm text-zinc-300">
                  {ROLE_LABELS[member.role]}
                </TableCell>
                <TableCell className="max-w-xs text-sm text-zinc-400">
                  {accessLabel(member)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={member.status === 'active' ? 'success' : 'danger'}
                  >
                    {member.status === 'active' ? 'Active' : 'Disabled'}
                  </Badge>
                </TableCell>
                <TableCell>
                  {canManageMember(member) ? (
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                        onClick={() => openDialog(member)}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={removingId === member.id}
                        onClick={() => void handleRemove(member)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        {removingId === member.id ? 'Removing...' : 'Remove'}
                      </Button>
                    </div>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <TeamMemberDialog
        key={dialogNonce}
        open={dialogState.open}
        onOpenChange={(open) => (open ? undefined : closeDialog())}
        member={dialogState.member}
        canAssignAdmin={canAssignAdmin}
        isSubmitting={isSaving}
        onAdd={handleAdd}
        onUpdate={handleUpdate}
      />
    </div>
  );
}
