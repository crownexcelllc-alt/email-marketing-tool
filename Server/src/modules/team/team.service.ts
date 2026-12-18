import { HttpStatus, Injectable } from '@nestjs/common';
import { hash } from 'bcryptjs';
import { AppException } from '../../common/exceptions/app.exception';
import {
  ALL_PERMISSIONS_WILDCARD,
  normalizePermissions,
} from '../../common/constants/permission.enum';
import { AuthUser } from '../../common/types/auth-user.type';
import { UserAccountStatus, UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import {
  resolveWorkspaceDataAccess,
  WorkspaceDataAccess,
} from '../workspaces/constants/workspace-data-access';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { AddTeamMemberDto, UpdateTeamMemberDto } from './dto/team.dto';

const PASSWORD_SALT_ROUNDS = 12;

export interface TeamMemberResponse {
  id: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  isSuperAdmin: boolean;
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
  status: UserAccountStatus;
  createdAt?: Date;
}

export interface TeamResponse {
  workspace: { id: string; name: string };
  canManage: boolean;
  members: TeamMemberResponse[];
}

/**
 * Workspace-scoped team management. Owners, workspace admins and Super Admins
 * can add members and decide their permissions; only owners/Super Admins can
 * hand out or change the admin role.
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly usersService: UsersService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async getTeam(actor: AuthUser): Promise<TeamResponse> {
    const workspaceId = this.requireWorkspaceId(actor);
    const workspace = await this.workspacesService.findById(workspaceId);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }

    const users = await this.usersService.listByWorkspace(workspaceId);

    return {
      workspace: { id: workspace.id, name: workspace.name },
      canManage: this.canManage(actor),
      members: users.map((user) => {
        const membership = workspace.members.find(
          (entry) => entry.userId.toString() === user.id,
        );
        return this.toMember(
          user,
          workspaceId,
          resolveWorkspaceDataAccess(
            membership?.role ?? WorkspaceRole.MEMBER,
            membership?.dataAccess,
          ),
        );
      }),
    };
  }

  async renameWorkspace(actor: AuthUser, name: string): Promise<{ id: string; name: string }> {
    const workspaceId = this.requireManager(actor);
    const workspace = await this.workspacesService.rename(workspaceId, name);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }

    return { id: workspace.id, name: workspace.name };
  }

  async addMember(actor: AuthUser, dto: AddTeamMemberDto): Promise<TeamMemberResponse> {
    const workspaceId = this.requireManager(actor);
    this.assertCanAssignRole(actor, dto.role);
    const permissions = this.validatePermissions(dto.permissions);
    const dataAccess = resolveWorkspaceDataAccess(dto.role, dto.dataAccess);

    const email = dto.email.trim().toLowerCase();
    if (await this.usersService.findByEmail(email)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
      );
    }

    const created = await this.usersService.createUserAsAdmin({
      fullName: dto.fullName.trim(),
      email,
      passwordHash: await hash(dto.password, PASSWORD_SALT_ROUNDS),
      permissions,
      createdByAdminId: actor.sub,
    });

    try {
      const user = await this.usersService.assignDefaultWorkspace(
        created.id,
        workspaceId,
        dto.role,
      );
      await this.workspacesService.addMember(workspaceId, created.id, dto.role, dataAccess);
      return this.toMember(user ?? created, workspaceId, dataAccess);
    } catch (error: unknown) {
      await this.usersService.deleteById(created.id);
      throw error;
    }
  }

  async updateMember(
    actor: AuthUser,
    memberId: string,
    dto: UpdateTeamMemberDto,
  ): Promise<TeamMemberResponse> {
    const workspaceId = this.requireManager(actor);
    const { user, role } = await this.loadManageableMember(actor, workspaceId, memberId);
    const currentDataAccess = await this.workspacesService.getMemberDataAccess(
      workspaceId,
      memberId,
    );

    if (dto.role !== undefined && dto.role !== role) {
      this.assertCanAssignRole(actor, dto.role);
      await this.usersService.setWorkspaceRole(memberId, workspaceId, dto.role);
      await this.workspacesService.setMemberRole(workspaceId, memberId, dto.role);
    }

    const dataAccess = {
      ...currentDataAccess.dataAccess,
      ...dto.dataAccess,
    };
    if (dto.dataAccess !== undefined) {
      await this.workspacesService.setMemberDataAccess(workspaceId, memberId, dataAccess);
    }

    const updated = await this.usersService.updateUserAdmin(user.id, {
      permissions:
        dto.permissions !== undefined ? this.validatePermissions(dto.permissions) : undefined,
      status: dto.status,
    });

    return this.toMember(updated ?? user, workspaceId, dataAccess);
  }

  async removeMember(actor: AuthUser, memberId: string): Promise<void> {
    const workspaceId = this.requireManager(actor);
    await this.loadManageableMember(actor, workspaceId, memberId);

    const remaining = await this.usersService.removeWorkspace(memberId, workspaceId);
    await this.workspacesService.removeMember(workspaceId, memberId);

    // An account that belonged only to this team has nothing left to log into.
    if (remaining && remaining.workspaces.length === 0) {
      await this.usersService.deleteById(memberId);
    }
  }

  private async loadManageableMember(
    actor: AuthUser,
    workspaceId: string,
    memberId: string,
  ): Promise<{ user: UserDocument; role: WorkspaceRole }> {
    if (memberId === actor.sub) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CANNOT_MODIFY_SELF',
        'You cannot change your own team access.',
      );
    }

    const user = await this.usersService.findById(memberId);
    const membership = user?.workspaces.find((w) => w.workspaceId.toString() === workspaceId);
    if (!user || !membership) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEMBER_NOT_FOUND',
        'This user is not a member of your team.',
      );
    }

    if (membership.role === WorkspaceRole.OWNER) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'CANNOT_MODIFY_OWNER',
        'The workspace owner cannot be changed here.',
      );
    }

    if (user.isSuperAdmin && !actor.isSuperAdmin) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'CANNOT_MODIFY_SUPER_ADMIN',
        'Only a Super Admin can change another Super Admin.',
      );
    }

    if (membership.role === WorkspaceRole.ADMIN) {
      this.assertCanAssignRole(actor, WorkspaceRole.ADMIN);
    }

    return { user, role: membership.role };
  }

  private requireWorkspaceId(actor: AuthUser): string {
    if (!actor.workspaceId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_REQUIRED',
        'No active workspace for this account.',
      );
    }

    return actor.workspaceId;
  }

  private requireManager(actor: AuthUser): string {
    const workspaceId = this.requireWorkspaceId(actor);
    if (!this.canManage(actor)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'TEAM_MANAGER_REQUIRED',
        'Only the workspace owner or an admin can manage the team.',
      );
    }

    return workspaceId;
  }

  private canManage(actor: AuthUser): boolean {
    const roles = actor.roles ?? [];
    return (
      Boolean(actor.isSuperAdmin) ||
      roles.includes(WorkspaceRole.OWNER) ||
      roles.includes(WorkspaceRole.ADMIN)
    );
  }

  private assertCanAssignRole(actor: AuthUser, role: WorkspaceRole): void {
    const isOwnerOrSuper =
      Boolean(actor.isSuperAdmin) || (actor.roles ?? []).includes(WorkspaceRole.OWNER);
    if (role === WorkspaceRole.ADMIN && !isOwnerOrSuper) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'OWNER_REQUIRED',
        'Only the workspace owner can manage admins.',
      );
    }
  }

  private validatePermissions(input: string[] | undefined): string[] {
    const { permissions, invalid } = normalizePermissions(input);
    if (invalid.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_PERMISSION',
        `Unknown permission key(s): ${invalid.join(', ')}`,
      );
    }

    return permissions;
  }

  private toMember(
    user: UserDocument,
    workspaceId: string,
    dataAccess: WorkspaceDataAccess,
  ): TeamMemberResponse {
    const membership = user.workspaces.find((w) => w.workspaceId.toString() === workspaceId);

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: membership?.role ?? WorkspaceRole.MEMBER,
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions?.length ? user.permissions : [ALL_PERMISSIONS_WILDCARD],
      dataAccess,
      status: user.status ?? UserAccountStatus.ACTIVE,
      createdAt: user.createdAt,
    };
  }
}
