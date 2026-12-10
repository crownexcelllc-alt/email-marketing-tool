import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../exceptions/app.exception';
import { ALL_PERMISSIONS_WILDCARD, Permission } from '../constants/permission.enum';
import { PERMISSION_METADATA_KEY } from '../decorators/require-permission.decorator';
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
 * - Users whose `permissions` include the '*' wildcard (the default for every
 *   existing/self-signup account) always pass — restriction is opt-in, set by
 *   a Super Admin explicitly narrowing a user's permissions.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    if (user.isSuperAdmin) {
      return true;
    }

    const permissions = user.permissions ?? [ALL_PERMISSIONS_WILDCARD];
    if (permissions.includes(ALL_PERMISSIONS_WILDCARD) || permissions.includes(required)) {
      return true;
    }

    throw new AppException(
      HttpStatus.FORBIDDEN,
      'PERMISSION_DENIED',
      `Your account does not have access to this feature (${required}).`,
    );
  }
}
