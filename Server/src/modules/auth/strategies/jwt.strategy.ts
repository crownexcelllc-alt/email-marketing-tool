import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AppException } from '../../../common/exceptions/app.exception';
import { ALL_PERMISSIONS_WILDCARD } from '../../../common/constants/permission.enum';
import { AuthUser } from '../../../common/types/auth-user.type';
import { UserAccountStatus } from '../../users/schemas/user.schema';
import { UsersService } from '../../users/users.service';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('jwt.secret', { infer: true }),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    // Always fetch the user fresh (not just when workspaceId is missing from
    // the token) so permission/status changes made by a Super Admin — e.g.
    // disabling an account or narrowing permissions — take effect on the very
    // next request, without waiting for the JWT to expire or a re-login.
    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    if (user.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'Your account has been disabled. Contact your administrator.',
      );
    }

    let workspaceId = payload.workspaceId;
    let roles = payload.roles;

    if (!workspaceId) {
      workspaceId =
        user.defaultWorkspaceId?.toString() ?? user.workspaces?.[0]?.workspaceId?.toString();
    }

    if (workspaceId && user.workspaces?.length) {
      const membership = user.workspaces.find(
        (workspaceRole) => workspaceRole.workspaceId.toString() === workspaceId,
      );

      roles = membership ? [membership.role] : roles;
    }

    return {
      sub: payload.sub,
      email: payload.email,
      workspaceId,
      roles,
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions?.length ? user.permissions : [ALL_PERMISSIONS_WILDCARD],
    };
  }
}
