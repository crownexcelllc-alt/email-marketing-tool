import { KeyRound, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PERMISSION_OPTIONS, ALL_PERMISSIONS_WILDCARD } from '@/lib/constants/permissions';
import type { AdminUser } from '@/lib/types/admin';

interface AdminUsersTableProps {
  users: AdminUser[];
  isLoading?: boolean;
  currentUserId?: string;
  deletingId?: string | null;
  onEdit: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}

function permissionLabels(permissions: string[]): string {
  if (permissions.includes(ALL_PERMISSIONS_WILDCARD)) {
    return 'All access';
  }

  if (permissions.length === 0) {
    return 'No access';
  }

  const byFeature = new Map<string, 'view' | 'edit'>();
  for (const grant of permissions) {
    const match = grant.match(/^([a-z_]+)(?::(view|edit))?$/);
    if (!match) continue;
    const feature = match[1];
    const action: 'view' | 'edit' = match[2] === 'view' ? 'view' : 'edit';
    const option = PERMISSION_OPTIONS.find((candidate) => candidate.value === feature);
    if (!option) continue;
    if (action === 'edit' || !byFeature.has(feature)) byFeature.set(feature, action);
  }

  return [...byFeature.entries()]
    .map(([feature, action]) => {
      const label = PERMISSION_OPTIONS.find((option) => option.value === feature)?.label ?? feature;
      return action === 'view' ? `${label} (view only)` : `${label} (view and edit)`;
    })
    .join(', ');
}

function LoadingRows() {
  return (
    <>
      {Array.from({ length: 4 }).map((_, idx) => (
        <TableRow key={idx}>
          <TableCell>
            <Skeleton className="h-4 w-36" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-44" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-48" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-5 w-16" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-8 w-40" />
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}

export function AdminUsersTable({
  users,
  isLoading = false,
  currentUserId,
  deletingId,
  onEdit,
  onResetPassword,
  onDelete,
}: AdminUsersTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>User</TableHead>
          <TableHead>Businesses</TableHead>
          <TableHead>Permissions</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <LoadingRows />
        ) : users.length === 0 ? (
          <TableRow>
            <TableCell colSpan={5} className="py-12 text-center text-zinc-500">
              No users found.
            </TableCell>
          </TableRow>
        ) : (
          users.map((user) => (
            <TableRow key={user.id}>
              <TableCell>
                <div className="flex items-center gap-2">
                  <div>
                    <p className="font-medium text-zinc-100">{user.fullName}</p>
                    <p className="text-xs text-zinc-500">{user.email}</p>
                  </div>
                  {user.isSuperAdmin ? (
                    <Badge variant="warning" className="gap-1">
                      <ShieldCheck className="h-3 w-3" />
                      Super Admin
                    </Badge>
                  ) : null}
                </div>
              </TableCell>
              <TableCell className="text-sm text-zinc-400">
                {user.workspaces.length === 0
                  ? '-'
                  : user.workspaces.map((ws) => `${ws.workspaceName} (${ws.role})`).join(', ')}
              </TableCell>
              <TableCell className="text-sm text-zinc-400">
                {user.isSuperAdmin ? 'All access' : permissionLabels(user.permissions)}
              </TableCell>
              <TableCell>
                <Badge variant={user.status === 'active' ? 'success' : 'danger'}>
                  {user.status === 'active' ? 'Active' : 'Disabled'}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                    onClick={() => onEdit(user)}
                  >
                    <Pencil className="mr-1 h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                    onClick={() => onResetPassword(user)}
                  >
                    <KeyRound className="mr-1 h-3.5 w-3.5" />
                    Reset Password
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => onDelete(user)}
                    disabled={deletingId === user.id || user.id === currentUserId}
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5" />
                    {deletingId === user.id ? 'Deleting...' : 'Delete'}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
