'use client';

import { useState } from 'react';
import { AccessControlPanel } from '@/components/settings/access-control-panel';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ALL_PERMISSIONS_WILDCARD } from '@/lib/constants/permissions';
import type { AdminBusinessUser } from '@/lib/types/admin';
import type { WorkspaceDataAccess } from '@/lib/types/team';

export interface UpdateBusinessUserAccessInput {
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
}

interface EditBusinessUserAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessName: string;
  user: AdminBusinessUser;
  isSubmitting: boolean;
  onSubmit: (userId: string, input: UpdateBusinessUserAccessInput) => Promise<void>;
}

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

export function EditBusinessUserAccessDialog({
  open,
  onOpenChange,
  businessName,
  user,
  isSubmitting,
  onSubmit,
}: EditBusinessUserAccessDialogProps) {
  const [fullAccess, setFullAccess] = useState(
    user.permissions.includes(ALL_PERMISSIONS_WILDCARD),
  );
  const [permissions, setPermissions] = useState(
    user.permissions.filter((permission) => permission !== ALL_PERMISSIONS_WILDCARD),
  );
  const [dataAccess, setDataAccess] = useState(user.dataAccess);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSubmit(user.id, {
      permissions: fullAccess ? [ALL_PERMISSIONS_WILDCARD] : permissions,
      dataAccess,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] min-w-0 flex-col overflow-hidden p-4 sm:h-[90dvh] sm:max-h-[90dvh] sm:max-w-4xl sm:p-6">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>Edit access for {user.fullName}</DialogTitle>
          <DialogDescription>
            Set the pages this account can use and the records it can see in {businessName}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1">
            <AccessControlPanel
              title="Page and record access"
              description="Page access applies to this user account. Record visibility applies only to this business."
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
              {isSubmitting ? 'Saving access...' : 'Save access'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
