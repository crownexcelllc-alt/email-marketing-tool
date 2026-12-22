import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import { CreateDefaultWorkspaceDto } from './dto/create-default-workspace.dto';
import { WorkspaceRole } from './constants/workspace-role.enum';
import {
  defaultWorkspaceDataAccess,
  resolveWorkspaceDataAccess,
  WorkspaceDataAccess,
} from './constants/workspace-data-access';
import { Workspace, WorkspaceDocument } from './schemas/workspace.schema';

@Injectable()
export class WorkspacesService {
  constructor(
    @InjectModel(Workspace.name)
    private readonly workspaceModel: Model<Workspace>,
  ) {}

  health(): { module: string; status: string; next: string } {
    return {
      module: 'workspaces',
      status: 'ready',
      next: 'Workspace persistence layer is active.',
    };
  }

  async createDefaultWorkspaceForUser(dto: CreateDefaultWorkspaceDto): Promise<WorkspaceDocument> {
    const ownerUserObjectId = this.toObjectId(dto.ownerUserId, 'INVALID_OWNER_ID');

    return this.workspaceModel.create({
      name: this.resolveDefaultWorkspaceName(dto.ownerFullName, dto.name),
      createdBy: ownerUserObjectId,
      members: [
        {
          userId: ownerUserObjectId,
          role: WorkspaceRole.OWNER,
          dataAccess: defaultWorkspaceDataAccess(WorkspaceRole.OWNER),
        },
      ],
    });
  }

  async findById(workspaceId: string): Promise<WorkspaceDocument | null> {
    if (!Types.ObjectId.isValid(workspaceId)) {
      return null;
    }

    return this.workspaceModel.findById(workspaceId).exec();
  }

  async deleteIfEmpty(workspaceId: string): Promise<void> {
    const result = await this.workspaceModel
      .deleteOne({
        _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
        members: { $size: 0 },
      })
      .exec();

    if (result.deletedCount === 0) {
      const workspace = await this.findById(workspaceId);
      if (!workspace) {
        throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
      }
      throw new AppException(
        HttpStatus.CONFLICT,
        'WORKSPACE_NOT_EMPTY',
        'Remove all workspace members before deleting this workspace.',
      );
    }
  }

  /** All workspaces, newest first — for the Super Admin panel's workspace picker. */
  async listAll(): Promise<WorkspaceDocument[]> {
    return this.workspaceModel.find().sort({ createdAt: -1 }).exec();
  }

  async addMember(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
    dataAccess: WorkspaceDataAccess = defaultWorkspaceDataAccess(role),
  ): Promise<void> {
    await this.workspaceModel
      .updateOne(
        { _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID') },
        {
          $addToSet: {
            members: {
              userId: this.toObjectId(userId, 'INVALID_USER_ID'),
              role,
              dataAccess,
            },
          },
        },
      )
      .exec();
  }

  async setMemberDataAccess(
    workspaceId: string,
    userId: string,
    dataAccess: WorkspaceDataAccess,
  ): Promise<void> {
    const result = await this.workspaceModel
      .updateOne(
        {
          _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
          'members.userId': this.toObjectId(userId, 'INVALID_USER_ID'),
        },
        { $set: { 'members.$.dataAccess': dataAccess } },
      )
      .exec();

    if (result.matchedCount !== 1) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'WORKSPACE_MEMBER_NOT_FOUND',
        'Workspace member not found.',
      );
    }
  }

  async getMemberDataAccess(
    workspaceId: string,
    userId: string,
  ): Promise<{ role: WorkspaceRole; dataAccess: WorkspaceDataAccess }> {
    const workspace = await this.findById(workspaceId);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }

    const member = workspace.members.find((entry) => entry.userId.toString() === userId);
    if (!member) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'WORKSPACE_ACCESS_DENIED',
        'You are not a member of this workspace.',
      );
    }

    return {
      role: member.role,
      dataAccess: resolveWorkspaceDataAccess(member.role, member.dataAccess),
    };
  }

  /**
   * Resolve data access for an authenticated workspace user. A verified Super
   * Admin acting as this exact workspace receives owner-level access while all
   * queries remain scoped to the selected workspace.
   */
  async getUserDataAccess(
    workspaceId: string,
    authUser: AuthUser,
  ): Promise<{ role: WorkspaceRole; dataAccess: WorkspaceDataAccess }> {
    if (
      authUser.isSuperAdmin &&
      authUser.workspaceId === workspaceId &&
      authUser.actingAsWorkspaceId === workspaceId
    ) {
      const workspace = await this.findById(workspaceId);
      if (!workspace) {
        throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
      }

      return {
        role: WorkspaceRole.OWNER,
        dataAccess: resolveWorkspaceDataAccess(WorkspaceRole.OWNER),
      };
    }

    return this.getMemberDataAccess(workspaceId, authUser.sub);
  }

  async rename(workspaceId: string, name: string): Promise<WorkspaceDocument | null> {
    return this.workspaceModel
      .findByIdAndUpdate(
        this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
        { $set: { name } },
        { returnDocument: 'after', runValidators: true },
      )
      .exec();
  }

  async setMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): Promise<void> {
    await this.workspaceModel
      .updateOne(
        {
          _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
          'members.userId': this.toObjectId(userId, 'INVALID_USER_ID'),
        },
        { $set: { 'members.$.role': role } },
      )
      .exec();
  }

  async removeMember(workspaceId: string, userId: string): Promise<void> {
    await this.workspaceModel
      .updateOne(
        { _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID') },
        { $pull: { members: { userId: this.toObjectId(userId, 'INVALID_USER_ID') } } },
      )
      .exec();
  }

  async ensureCategories(workspaceId: string, categories: string[]): Promise<void> {
    const normalized = Array.from(
      new Set(
        categories.map((category) => category.trim()).filter((category) => category.length > 0),
      ),
    );

    if (normalized.length === 0) {
      return;
    }

    await this.workspaceModel
      .updateOne(
        { _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID') },
        {
          $addToSet: {
            categories: { $each: normalized },
          },
        },
      )
      .exec();
  }

  async listCategories(workspaceId: string): Promise<string[]> {
    const workspace = await this.findById(workspaceId);
    if (!workspace) {
      return [];
    }

    return Array.from(
      new Set((workspace.categories ?? []).map((category) => category.trim()).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));
  }

  async removeCategory(workspaceId: string, category: string): Promise<void> {
    const normalizedCategory = category.trim();
    if (!normalizedCategory) {
      return;
    }

    await this.workspaceModel
      .updateOne(
        { _id: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID') },
        {
          $pull: {
            categories: normalizedCategory,
          },
        },
      )
      .exec();
  }

  private resolveDefaultWorkspaceName(fullName: string, customName?: string): string {
    const name = customName?.trim();
    if (name) {
      return name;
    }

    const firstName = fullName.trim().split(/\s+/)[0] ?? 'My';
    return `${firstName}'s Workspace`;
  }

  private toObjectId(id: string, code: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, code, 'Invalid ObjectId provided');
    }

    return new Types.ObjectId(id);
  }
}
