import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../exceptions/app.exception';
import { hasFeaturePermission } from '../constants/permission.enum';
import {
  PERMISSION_METADATA_KEY,
  RequiredFeaturePermission,
} from '../decorators/require-permission.decorator';
import { AuthUser } from '../types/auth-user.type';

interface RequestWithUser {
  user?: AuthUser;
}

/**
 * Runs after JwtAuthGuard. Reads the @RequirePermission(...) metadata off the
 * route/controller and checks the authenticated user against it.
 *
 * - No metadata on the route -> allowed (authenticated-only, unrestricted).
 * - Super Admins always pass.
 * - An explicit wildcard grant allows every feature. Missing permission lists
 *   retain legacy unrestricted behavior, and an empty list denies all features.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const metadata = this.reflector.getAllAndOverride<
      RequiredFeaturePermission | RequiredFeaturePermission[] | undefined
    >(PERMISSION_METADATA_KEY, [context.getHandler(), context.getClass()]);

    if (!metadata) {
      return true;
    }

    const requiredPermissions = Array.isArray(metadata) ? metadata : [metadata];

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    if (user.isSuperAdmin) {
      return true;
    }

    for (const required of requiredPermissions) {
      if (hasFeaturePermission(user.permissions, required.permission, required.action)) {
        continue;
      }

      throw new AppException(
        HttpStatus.FORBIDDEN,
        'PERMISSION_DENIED',
        required.action === 'edit' &&
          hasFeaturePermission(user.permissions, required.permission, 'view')
          ? `Your account can view this feature but cannot edit it (${required.permission}).`
          : `Your account does not have access to this feature (${required.permission}).`,
      );
    }

    return true;
  }
}
