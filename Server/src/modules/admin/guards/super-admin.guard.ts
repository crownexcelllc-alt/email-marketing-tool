import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { AuthUser } from '../../../common/types/auth-user.type';

interface RequestWithUser {
  user?: AuthUser;
}

/**
 * Gates the entire Admin module. Only users with isSuperAdmin=true may pass —
 * there is no partial/permission-based access to user management itself.
 * Must run after JwtAuthGuard (which populates request.user).
 */
@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    if (!user.isSuperAdmin) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'SUPER_ADMIN_REQUIRED',
        'Only a Super Admin can access this.',
      );
    }

    return true;
  }
}
