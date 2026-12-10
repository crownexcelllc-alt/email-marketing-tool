import { SetMetadata } from '@nestjs/common';
import { Permission } from '../constants/permission.enum';

export const PERMISSION_METADATA_KEY = 'requiredPermission';

/**
 * Marks a controller (or a single route) as requiring a given feature
 * permission. Enforced by PermissionsGuard. Super Admins and users whose
 * permissions include the wildcard ('*', the default) always pass.
 */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_METADATA_KEY, permission);
