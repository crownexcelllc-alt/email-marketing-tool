import { SetMetadata } from '@nestjs/common';
import { Permission, PermissionAction } from '../constants/permission.enum';

export const PERMISSION_METADATA_KEY = 'requiredPermission';

export interface RequiredFeaturePermission {
  permission: Permission;
  action: PermissionAction;
}

/**
 * Marks a controller (or a single route) as requiring a given feature
 * permission. Enforced by PermissionsGuard. Super Admins and users with an
 * explicit wildcard grant always pass.
 */
export const RequirePermission = (permission: Permission, action: PermissionAction = 'view') =>
  SetMetadata(PERMISSION_METADATA_KEY, { permission, action } satisfies RequiredFeaturePermission);

export const RequireAllPermissions = (...permissions: RequiredFeaturePermission[]) =>
  SetMetadata(PERMISSION_METADATA_KEY, permissions satisfies RequiredFeaturePermission[]);
