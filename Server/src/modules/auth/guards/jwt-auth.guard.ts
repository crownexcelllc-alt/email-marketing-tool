import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AppException } from '../../../common/exceptions/app.exception';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = unknown>(
    error: unknown,
    user: TUser,
    info: { message?: string } | undefined,
    _context: ExecutionContext,
  ): TUser {
    // Preserve a specific error (e.g. ACCOUNT_DISABLED from JwtStrategy.validate)
    // instead of flattening everything into a generic 401.
    if (error instanceof AppException) {
      throw error;
    }

    if (error || !user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        info?.message ?? 'Unauthorized',
      );
    }

    return user;
  }
}
