import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AppException } from '../../../common/exceptions/app.exception';
import { ALL_PERMISSIONS_WILDCARD } from '../../../common/constants/permission.enum';
import { AuthUser } from '../../../common/types/auth-user.type';
import { UserAccountStatus } from '../../users/schemas/user.schema';
import { UsersService } from '../../users/users.service';
import { WorkspacesService } from '../../workspaces/workspaces.service';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly workspacesService: WorkspacesService,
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

    if (user.isSuperAdmin && payload.actingAsWorkspaceId) {
      if (payload.workspaceId !== payload.actingAsWorkspaceId) {
        throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
      }

      const workspace = await this.workspacesService.findById(payload.actingAsWorkspaceId);
      if (!workspace) {
        throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
      }

      return {
        sub: user.id,
        email: user.email,
        workspaceId: workspace.id,
        actingAsWorkspaceId: workspace.id,
        roles: [],
        isSuperAdmin: true,
        permissions: user.permissions ?? [ALL_PERMISSIONS_WILDCARD],
      };
    }

    let workspaceId = payload.workspaceId;
    let membership = workspaceId
      ? user.workspaces?.find(
          (workspaceRole) => workspaceRole.workspaceId.toString() === workspaceId,
        )
      : undefined;

    // Role and workspace claims in the JWT may be stale after a Super Admin
    // transfers a user or changes their role. Use the current membership and
    // fall back to the current default workspace when the claimed one was removed.
    if (!membership) {
      const defaultWorkspaceId = user.defaultWorkspaceId?.toString();
      membership =
        user.workspaces?.find(
          (workspaceRole) => workspaceRole.workspaceId.toString() === defaultWorkspaceId,
        ) ?? user.workspaces?.[0];
      workspaceId = membership?.workspaceId.toString();
    }

    const roles = membership ? [membership.role] : [];

    return {
      sub: payload.sub,
      email: payload.email,
      workspaceId,
      roles,
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions ?? [ALL_PERMISSIONS_WILDCARD],
    };
  }
}
