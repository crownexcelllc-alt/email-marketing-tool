import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  WORKSPACE_ROLE_VALUES,
  WorkspaceRole,
} from '../../workspaces/constants/workspace-role.enum';
import { ALL_PERMISSIONS_WILDCARD } from '../../../common/constants/permission.enum';

@Schema({ _id: false })
export class UserWorkspaceRole {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', required: true })
  workspaceId!: Types.ObjectId;

  @Prop({ required: true, enum: WORKSPACE_ROLE_VALUES })
  role!: WorkspaceRole;
}

export enum UserAccountStatus {
  ACTIVE = 'active',
  DISABLED = 'disabled',
}
export const USER_ACCOUNT_STATUS_VALUES = Object.values(UserAccountStatus);

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, trim: true, minlength: 2, maxlength: 120 })
  fullName!: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, select: false })
  passwordHash!: string;

  @Prop({ type: [String], default: [] })
  roles!: string[];

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', default: null })
  defaultWorkspaceId!: Types.ObjectId | null;

  @Prop({ type: [UserWorkspaceRole], default: [] })
  workspaces!: UserWorkspaceRole[];

  /** Platform-level super admin: bypasses every permission check, can manage all users. */
  @Prop({ type: Boolean, default: false })
  isSuperAdmin!: boolean;

  /**
   * Feature permission keys (see Permission enum). Defaults to the wildcard
   * ['*'] for every existing/self-signup account, meaning unrestricted —
   * exactly today's behavior. Restriction only applies once a Super Admin
   * explicitly narrows this to a specific subset.
   */
  @Prop({ type: [String], default: [ALL_PERMISSIONS_WILDCARD] })
  permissions!: string[];

  /** DISABLED blocks login and invalidates existing sessions immediately. */
  @Prop({ type: String, enum: USER_ACCOUNT_STATUS_VALUES, default: UserAccountStatus.ACTIVE })
  status!: UserAccountStatus;

  /** Set when a Super Admin created this account directly (vs. self-signup). */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  createdByAdminId!: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

UserSchema.index({ email: 1 }, { unique: true });
