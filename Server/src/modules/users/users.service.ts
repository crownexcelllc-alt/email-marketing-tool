import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import { ALL_PERMISSIONS_WILDCARD } from '../../common/constants/permission.enum';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import { User, UserAccountStatus, UserDocument } from './schemas/user.schema';

interface CreateUserInput {
  fullName: string;
  email: string;
  passwordHash: string;
}

interface CreateUserAsAdminInput extends CreateUserInput {
  isSuperAdmin?: boolean;
  permissions?: string[];
  createdByAdminId: string;
}

interface UpdateUserAdminInput {
  fullName?: string;
  isSuperAdmin?: boolean;
  permissions?: string[];
  status?: UserAccountStatus;
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly userModel: Model<User>) {}

  health(): { module: string; status: string; next: string } {
    return {
      module: 'users',
      status: 'ready',
      next: 'Users persistence layer is active.',
    };
  }

  async createUser(input: CreateUserInput): Promise<UserDocument> {
    return this.userModel.create(input);
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email }).exec();
  }

  async findByEmailWithPassword(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email }).select('+passwordHash').exec();
  }

  async findByEmailLocalPart(localPart: string): Promise<UserDocument | null> {
    const escapedLocalPart = localPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = await this.userModel
      .find({ email: new RegExp(`^${escapedLocalPart}@`, 'i') })
      .limit(2)
      .exec();

    return matches.length === 1 ? matches[0] : null;
  }

  async findById(userId: string): Promise<UserDocument | null> {
    return this.userModel.findById(userId).exec();
  }

  async assignDefaultWorkspace(
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
  ): Promise<UserDocument | null> {
    const workspaceObjectId = this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID');

    return this.userModel
      .findByIdAndUpdate(
        userId,
        {
          $set: { defaultWorkspaceId: workspaceObjectId },
          $addToSet: {
            workspaces: {
              workspaceId: workspaceObjectId,
              role,
            },
          },
        },
        { returnDocument: 'after' },
      )
      .exec();
  }

  async deleteById(userId: string): Promise<void> {
    await this.userModel.findByIdAndDelete(userId).exec();
  }

  /** All users on the platform, newest first — for the Super Admin panel. */
  async listAll(): Promise<UserDocument[]> {
    return this.userModel.find().sort({ createdAt: -1 }).exec();
  }

  async createUserAsAdmin(input: CreateUserAsAdminInput): Promise<UserDocument> {
    return this.userModel.create({
      fullName: input.fullName,
      email: input.email,
      passwordHash: input.passwordHash,
      isSuperAdmin: input.isSuperAdmin ?? false,
      permissions: input.permissions ?? [ALL_PERMISSIONS_WILDCARD],
      createdByAdminId: this.toObjectId(input.createdByAdminId, 'INVALID_ADMIN_ID'),
    });
  }

  async updateUserAdmin(userId: string, input: UpdateUserAdminInput): Promise<UserDocument | null> {
    const update: Record<string, unknown> = {};
    if (input.fullName !== undefined) update.fullName = input.fullName;
    if (input.isSuperAdmin !== undefined) update.isSuperAdmin = input.isSuperAdmin;
    if (input.permissions !== undefined) {
      update.permissions = input.permissions;
    }
    if (input.status !== undefined) update.status = input.status;

    return this.userModel
      .findByIdAndUpdate(userId, { $set: update }, { returnDocument: 'after' })
      .exec();
  }

  async listByWorkspace(workspaceId: string): Promise<UserDocument[]> {
    return this.userModel
      .find({ 'workspaces.workspaceId': this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID') })
      .sort({ createdAt: 1 })
      .exec();
  }

  async setWorkspaceRole(
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
  ): Promise<UserDocument | null> {
    return this.userModel
      .findOneAndUpdate(
        {
          _id: this.toObjectId(userId, 'INVALID_USER_ID'),
          'workspaces.workspaceId': this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
        },
        { $set: { 'workspaces.$.role': role } },
        { returnDocument: 'after' },
      )
      .exec();
  }

  /** Drops the membership; falls back to another workspace as default if one remains. */
  async removeWorkspace(userId: string, workspaceId: string): Promise<UserDocument | null> {
    const workspaceObjectId = this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID');
    const user = await this.userModel
      .findByIdAndUpdate(
        userId,
        { $pull: { workspaces: { workspaceId: workspaceObjectId } } },
        { returnDocument: 'after' },
      )
      .exec();

    if (user && user.defaultWorkspaceId?.equals(workspaceObjectId)) {
      user.defaultWorkspaceId = user.workspaces[0]?.workspaceId ?? null;
      await user.save();
    }

    return user;
  }

  async setPasswordHash(userId: string, passwordHash: string): Promise<UserDocument | null> {
    return this.userModel
      .findByIdAndUpdate(userId, { $set: { passwordHash } }, { returnDocument: 'after' })
      .exec();
  }

  private toObjectId(id: string, code: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, code, 'Invalid ObjectId provided');
    }

    return new Types.ObjectId(id);
  }
}
