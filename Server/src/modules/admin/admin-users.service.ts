import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { hash } from 'bcryptjs';
import { AppException } from '../../common/exceptions/app.exception';
import {
  ALL_PERMISSIONS_WILDCARD,
  normalizePermissions,
} from '../../common/constants/permission.enum';
import { UserAccountStatus, UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import {
  resolveWorkspaceDataAccess,
  WorkspaceDataAccess,
} from '../workspaces/constants/workspace-data-access';
import { WorkspaceDocument } from '../workspaces/schemas/workspace.schema';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { TemplateImagesService } from '../template-images/template-images.service';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import {
  AdminUserResponse,
  AdminUserWorkspaceSummary,
  AdminWorkspaceOption,
} from './types/admin-user.response';

const PASSWORD_SALT_ROUNDS = 12;

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly usersService: UsersService,
    private readonly workspacesService: WorkspacesService,
    @InjectConnection() private readonly connection: Connection,
    @Optional() private readonly templateImagesService?: TemplateImagesService,
  ) {}

  async listUsers(): Promise<AdminUserResponse[]> {
    const [users, workspaces] = await Promise.all([
      this.usersService.listAll(),
      this.workspacesService.listAll(),
    ]);

    const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));

    return users.map((user) => this.toResponse(user, workspaceById));
  }

  async listWorkspaceOptions(): Promise<AdminWorkspaceOption[]> {
    const workspaces = await this.workspacesService.listAll();
    return workspaces.map((ws) => ({ id: ws.id, name: ws.name }));
  }

  async deleteWorkspace(workspaceId: string): Promise<{ storageCleanupFailed: boolean }> {
    const workspace = await this.workspacesService.findById(workspaceId);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Business not found');
    }

    const workspaceObjectId = new Types.ObjectId(workspaceId);
    const session = await this.connection.startSession();

    try {
      await session.withTransaction(async () => {
        const currentWorkspace = await this.connection
          .collection('workspaces')
          .findOne({ _id: workspaceObjectId }, { session });
        if (!currentWorkspace) {
          throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Business not found');
        }

        const historicalCollections = new Set([
          'activity_logs',
          'contact_activities',
          'send_events',
          'tracking_events',
          'whatsapp_webhook_events',
        ]);
        const workspaceScopedCollections = new Set(
          this.connection
            .modelNames()
            .map((modelName) => this.connection.model(modelName))
            .filter((model) => Boolean(model.schema.path('workspaceId')))
            .map((model) => model.collection.name)
            .filter(
              (collectionName) =>
                collectionName !== 'workspaces' && !historicalCollections.has(collectionName),
            ),
        );

        for (const collectionName of workspaceScopedCollections) {
          await this.connection
            .collection(collectionName)
            .deleteMany({ workspaceId: workspaceObjectId }, { session });
        }

        const usersCollection = this.connection.collection('users');
        const associatedUsers = await usersCollection
          .find(
            { 'workspaces.workspaceId': workspaceObjectId },
            {
              session,
              projection: { _id: 1, workspaces: 1, defaultWorkspaceId: 1, isSuperAdmin: 1 },
            },
          )
          .toArray();

        for (const record of associatedUsers) {
          const user = record as {
            _id: Types.ObjectId;
            workspaces?: Array<{ workspaceId: Types.ObjectId }>;
            defaultWorkspaceId?: Types.ObjectId | null;
            isSuperAdmin?: boolean;
          };
          const remainingWorkspaces = (user.workspaces ?? []).filter(
            (membership) => membership.workspaceId.toString() !== workspaceId,
          );

          if (remainingWorkspaces.length === 0 && !user.isSuperAdmin) {
            await usersCollection.deleteOne({ _id: user._id }, { session });
            continue;
          }

          const currentDefaultWorkspaceId = user.defaultWorkspaceId?.toString();
          const nextDefaultWorkspaceId = remainingWorkspaces.some(
            (membership) => membership.workspaceId.toString() === currentDefaultWorkspaceId,
          )
            ? user.defaultWorkspaceId
            : (remainingWorkspaces[0]?.workspaceId ?? null);

          await usersCollection.updateOne(
            { _id: user._id },
            {
              $set: {
                workspaces: remainingWorkspaces,
                defaultWorkspaceId: nextDefaultWorkspaceId,
              },
            },
            { session },
          );
        }

        await this.connection
          .collection('workspaces')
          .deleteOne({ _id: workspaceObjectId }, { session });
      });
    } finally {
      await session.endSession();
    }

    try {
      await this.templateImagesService?.deleteWorkspaceStorage(workspaceId);
      return { storageCleanupFailed: false };
    } catch {
      return { storageCleanupFailed: true };
    }
  }

  async updateUserWorkspaceRole(
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
    requestedDataAccess?: Partial<WorkspaceDataAccess>,
    requestedPermissions?: string[],
  ): Promise<void> {
    const [user, workspace] = await Promise.all([
      this.usersService.findById(userId),
      this.workspacesService.findById(workspaceId),
    ]);
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    }
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }

    const userHasMembership = user.workspaces.some(
      (membership) => membership.workspaceId.toString() === workspaceId,
    );
    const workspaceHasMember = workspace.members.some(
      (member) => member.userId.toString() === userId,
    );
    if (!userHasMembership || !workspaceHasMember) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_MEMBERSHIP_NOT_FOUND',
        'The user must be a member of the selected workspace before changing their role.',
      );
    }

    const userObjectId = new Types.ObjectId(userId);
    const workspaceObjectId = new Types.ObjectId(workspaceId);
    const currentMember = workspace.members.find((member) => member.userId.toString() === userId);
    if (!currentMember) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_MEMBERSHIP_NOT_FOUND',
        'The user must be a member of the selected workspace before changing their role.',
      );
    }
    const dataAccess = requestedDataAccess
      ? {
          ...resolveWorkspaceDataAccess(currentMember.role, currentMember.dataAccess),
          ...requestedDataAccess,
        }
      : undefined;
    const permissions =
      requestedPermissions !== undefined
        ? this.validatePermissions(requestedPermissions)
        : undefined;
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const userUpdate = await this.connection.collection('users').updateOne(
          { _id: userObjectId, 'workspaces.workspaceId': workspaceObjectId },
          {
            $set: {
              'workspaces.$.role': role,
              ...(permissions ? { permissions } : {}),
            },
          },
          { session },
        );
        const workspaceUpdate = await this.connection.collection('workspaces').updateOne(
          { _id: workspaceObjectId, 'members.userId': userObjectId },
          {
            $set: {
              'members.$.role': role,
              ...(dataAccess ? { 'members.$.dataAccess': dataAccess } : {}),
            },
          },
          { session },
        );

        if (userUpdate.matchedCount !== 1 || workspaceUpdate.matchedCount !== 1) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'WORKSPACE_ROLE_UPDATE_FAILED',
            'The user workspace role could not be updated.',
          );
        }
      });

      const [updatedUser, updatedWorkspace] = await Promise.all([
        this.usersService.findById(userId),
        this.workspacesService.findById(workspaceId),
      ]);
      const updatedUserRole = updatedUser?.workspaces.find(
        (membership) => membership.workspaceId.toString() === workspaceId,
      )?.role;
      const updatedWorkspaceRole = updatedWorkspace?.members.find(
        (member) => member.userId.toString() === userId,
      )?.role;
      const updatedWorkspaceMember = updatedWorkspace?.members.find(
        (member) => member.userId.toString() === userId,
      );
      if (updatedUserRole !== role || updatedWorkspaceRole !== role) {
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'WORKSPACE_ROLE_UPDATE_NOT_VERIFIED',
          'The workspace role update could not be verified.',
        );
      }
      if (
        permissions &&
        JSON.stringify(updatedUser?.permissions ?? [ALL_PERMISSIONS_WILDCARD]) !==
          JSON.stringify(permissions)
      ) {
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'USER_PERMISSIONS_UPDATE_NOT_VERIFIED',
          'The user permissions update could not be verified.',
        );
      }
      if (
        dataAccess &&
        JSON.stringify(resolveWorkspaceDataAccess(role, updatedWorkspaceMember?.dataAccess)) !==
          JSON.stringify(resolveWorkspaceDataAccess(role, dataAccess))
      ) {
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'WORKSPACE_DATA_ACCESS_NOT_VERIFIED',
          'The workspace data visibility update could not be verified.',
        );
      }
    } finally {
      await session.endSession();
    }
  }

  async transferUserWorkspace(
    userId: string,
    sourceWorkspaceId: string,
    targetWorkspaceId: string,
    targetRole: WorkspaceRole,
    includeData: boolean,
  ): Promise<void> {
    if (sourceWorkspaceId === targetWorkspaceId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_TRANSFER_SAME_TARGET',
        'The source and target workspaces are the same.',
      );
    }

    const [source, target, user] = await Promise.all([
      this.workspacesService.findById(sourceWorkspaceId),
      this.workspacesService.findById(targetWorkspaceId),
      this.usersService.findById(userId),
    ]);
    if (!source || !target) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    }

    const sourceObjectId = new Types.ObjectId(sourceWorkspaceId);
    const targetObjectId = new Types.ObjectId(targetWorkspaceId);
    const sourceMembers = source.members ?? [];
    if (!sourceMembers.some((member) => member.userId.toString() === userId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'USER_NOT_IN_SOURCE_WORKSPACE',
        'The selected user is not a member of the selected workspace.',
      );
    }

    const session = await this.connection.startSession();
    try {
      const db = this.connection.db;
      if (!db) {
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATABASE_NOT_READY',
          'Database connection is not ready.',
        );
      }
      await session.withTransaction(async () => {
        const membersToMove = includeData
          ? sourceMembers
          : sourceMembers.filter((member) => member.userId.toString() === userId);

        if (includeData) {
          const collections = [
            'activity_logs',
            'campaign_recipients',
            'campaigns',
            'contact_import_history',
            'contacts',
            'email_verification_logs',
            'send_events',
            'inbox_messages',
            'segments',
            'sender_accounts',
            'workspace_settings',
            'suppressions',
            'template_image_files',
            'template_image_folders',
            'templates',
            'warmup_events',
          ];
          for (const collectionName of collections) {
            await db
              .collection(collectionName)
              .updateMany(
                { workspaceId: sourceObjectId },
                { $set: { workspaceId: targetObjectId } },
                { session },
              );
          }
        }

        for (const member of membersToMove) {
          const memberId = member.userId;
          const role = memberId.toString() === userId ? targetRole : member.role;
          const dataAccess = resolveWorkspaceDataAccess(role, member.dataAccess);
          const userUpdate = await db.collection('users').updateOne(
            { _id: memberId },
            {
              $pull: {
                workspaces: { workspaceId: { $in: [sourceObjectId, targetObjectId] } },
              },
              $set: { defaultWorkspaceId: targetObjectId },
            } as any,
            { session },
          );
          if (userUpdate.matchedCount !== 1 || userUpdate.modifiedCount !== 1) {
            throw new AppException(
              HttpStatus.CONFLICT,
              'USER_WORKSPACE_TRANSFER_NOT_APPLIED',
              'The user workspace membership could not be updated.',
            );
          }
          await db
            .collection('users')
            .updateOne(
              { _id: memberId },
              { $addToSet: { workspaces: { workspaceId: targetObjectId, role } } },
              { session },
            );
          await db
            .collection('workspaces')
            .updateOne(
              { _id: sourceObjectId },
              { $pull: { members: { userId: memberId } } } as any,
              { session },
            );
          await db
            .collection('workspaces')
            .updateOne(
              { _id: targetObjectId },
              { $pull: { members: { userId: memberId } } } as any,
              { session },
            );
          await db
            .collection('workspaces')
            .updateOne(
              { _id: targetObjectId },
              { $addToSet: { members: { userId: memberId, role, dataAccess } } },
              { session },
            );
        }
      });

      const [updatedUser, updatedSource, updatedTarget] = await Promise.all([
        this.usersService.findById(userId),
        this.workspacesService.findById(sourceWorkspaceId),
        this.workspacesService.findById(targetWorkspaceId),
      ]);
      const userHasTarget = updatedUser?.workspaces.some(
        (membership) => membership.workspaceId.toString() === targetWorkspaceId,
      );
      const targetUserRole = updatedUser?.workspaces.find(
        (membership) => membership.workspaceId.toString() === targetWorkspaceId,
      )?.role;
      const userHasSource = updatedUser?.workspaces.some(
        (membership) => membership.workspaceId.toString() === sourceWorkspaceId,
      );
      const targetHasUser = updatedTarget?.members.some(
        (member) => member.userId.toString() === userId,
      );
      const targetMemberRole = updatedTarget?.members.find(
        (member) => member.userId.toString() === userId,
      )?.role;
      const sourceHasUser = updatedSource?.members.some(
        (member) => member.userId.toString() === userId,
      );
      if (
        !userHasTarget ||
        targetUserRole !== targetRole ||
        userHasSource ||
        !targetHasUser ||
        targetMemberRole !== targetRole ||
        sourceHasUser
      ) {
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'WORKSPACE_TRANSFER_NOT_VERIFIED',
          'The transfer could not be verified. Refresh the user and workspace records before retrying.',
        );
      }
    } catch (error: unknown) {
      if (error instanceof AppException) throw error;
      if ((error as { code?: number })?.code === 11000) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'WORKSPACE_TRANSFER_CONFLICT',
          'The transfer would create duplicate records in the target workspace. Resolve the duplicate names or settings first.',
        );
      }
      throw new AppException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'WORKSPACE_TRANSFER_FAILED',
        'Unable to transfer the workspace data.',
      );
    } finally {
      await session.endSession();
    }
  }

  async createUser(dto: CreateAdminUserDto, actingAdminId: string): Promise<AdminUserResponse> {
    if (dto.workspaceId && dto.workspaceName) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_SELECTION_CONFLICT',
        'Choose an existing workspace or enter a new workspace name, not both.',
      );
    }
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists',
      );
    }

    const permissions = this.validatePermissions(dto.permissions);
    const passwordHash = await hash(dto.password, PASSWORD_SALT_ROUNDS);

    let user = await this.usersService.createUserAsAdmin({
      fullName: dto.fullName.trim(),
      email,
      passwordHash,
      isSuperAdmin: dto.isSuperAdmin ?? false,
      permissions,
      createdByAdminId: actingAdminId,
    });

    try {
      if (dto.workspaceId) {
        const workspace = await this.workspacesService.findById(dto.workspaceId);
        if (!workspace) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            'WORKSPACE_NOT_FOUND',
            'Workspace not found',
          );
        }

        const role = dto.workspaceRole ?? WorkspaceRole.MEMBER;
        const updated = await this.usersService.assignDefaultWorkspace(
          user.id,
          dto.workspaceId,
          role,
        );
        await this.workspacesService.addMember(
          dto.workspaceId,
          user.id,
          role,
          resolveWorkspaceDataAccess(role, dto.dataAccess),
        );
        if (updated) user = updated;
      } else {
        const workspace = await this.workspacesService.createDefaultWorkspaceForUser({
          ownerUserId: user.id,
          ownerFullName: user.fullName,
          name: dto.workspaceName,
        });
        const updated = await this.usersService.assignDefaultWorkspace(
          user.id,
          workspace.id,
          WorkspaceRole.OWNER,
        );
        if (updated) user = updated;
      }
    } catch (error: unknown) {
      // Don't leave an orphaned user account if workspace setup fails.
      await this.usersService.deleteById(user.id);
      if (error instanceof AppException) {
        throw error;
      }
      throw new AppException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'USER_WORKSPACE_SETUP_FAILED',
        'Unable to complete workspace setup for the new user.',
      );
    }

    const workspaceNameById = await this.workspaceNameMap();
    return this.toResponse(user, workspaceNameById);
  }

  async updateUser(
    userId: string,
    dto: UpdateAdminUserDto,
    actingAdminId: string,
  ): Promise<AdminUserResponse> {
    if (userId === actingAdminId) {
      if (dto.isSuperAdmin === false) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'CANNOT_REVOKE_OWN_SUPER_ADMIN',
          'You cannot remove your own Super Admin access.',
        );
      }
      if (dto.status === UserAccountStatus.DISABLED) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'CANNOT_DISABLE_SELF',
          'You cannot disable your own account.',
        );
      }
    }

    const permissions =
      dto.permissions !== undefined ? this.validatePermissions(dto.permissions) : undefined;

    const updated = await this.usersService.updateUserAdmin(userId, {
      fullName: dto.fullName,
      isSuperAdmin: dto.isSuperAdmin,
      permissions,
      status: dto.status,
    });

    if (!updated) {
      throw new AppException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    }

    const workspaceNameById = await this.workspaceNameMap();
    return this.toResponse(updated, workspaceNameById);
  }

  async deleteUser(userId: string, actingAdminId: string): Promise<void> {
    if (userId === actingAdminId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CANNOT_DELETE_SELF',
        'You cannot delete your own account.',
      );
    }

    await this.usersService.deleteById(userId);
  }

  async resetPassword(userId: string, newPassword: string): Promise<void> {
    const passwordHash = await hash(newPassword, PASSWORD_SALT_ROUNDS);
    const updated = await this.usersService.setPasswordHash(userId, passwordHash);
    if (!updated) {
      throw new AppException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    }
  }

  /** Accepts '*' or any real Permission key; rejects anything else. */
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

  private async workspaceNameMap(): Promise<Map<string, WorkspaceDocument>> {
    const workspaces = await this.workspacesService.listAll();
    return new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  }

  private toResponse(
    user: UserDocument,
    workspaceById: Map<string, WorkspaceDocument>,
  ): AdminUserResponse {
    const workspaces: AdminUserWorkspaceSummary[] = (user.workspaces ?? []).map((wr) => {
      const workspaceId = wr.workspaceId.toString();
      const workspace = workspaceById.get(workspaceId);
      const member = workspace?.members.find((entry) => entry.userId.toString() === user.id);
      return {
        workspaceId,
        workspaceName: workspace?.name ?? 'Unknown workspace',
        role: wr.role,
        dataAccess: resolveWorkspaceDataAccess(wr.role, member?.dataAccess),
      };
    });

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions ?? [ALL_PERMISSIONS_WILDCARD],
      status: user.status ?? UserAccountStatus.ACTIVE,
      workspaces,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
