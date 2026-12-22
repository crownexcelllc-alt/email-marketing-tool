import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { WORKSPACE_ROLE_VALUES, WorkspaceRole } from '../constants/workspace-role.enum';
import {
  WORKSPACE_DATA_SCOPE_VALUES,
  WorkspaceDataAccess,
  WorkspaceDataScope,
} from '../constants/workspace-data-access';

@Schema({ _id: false })
export class WorkspaceDataAccessSettings {
  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  campaigns!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  contacts!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  senderAccounts!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  templates!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  warmup!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  inbox!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  segments!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  analytics!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  emailVerifier!: WorkspaceDataScope;

  @Prop({ type: String, enum: WORKSPACE_DATA_SCOPE_VALUES, required: true })
  history!: WorkspaceDataScope;
}

const WorkspaceDataAccessSchema = SchemaFactory.createForClass(WorkspaceDataAccessSettings);

@Schema({ _id: false })
export class WorkspaceMember {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, enum: WORKSPACE_ROLE_VALUES })
  role!: WorkspaceRole;

  @Prop({ type: WorkspaceDataAccessSchema, default: undefined })
  dataAccess?: WorkspaceDataAccess;
}

@Schema({ timestamps: true, collection: 'workspaces' })
export class Workspace {
  @Prop({ required: true, trim: true, minlength: 2, maxlength: 120 })
  name!: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  @Prop({ type: [String], default: [] })
  categories!: string[];

  @Prop({ type: [WorkspaceMember], default: [] })
  members!: WorkspaceMember[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type WorkspaceDocument = HydratedDocument<Workspace>;
export const WorkspaceSchema = SchemaFactory.createForClass(Workspace);

WorkspaceSchema.index({ createdBy: 1 });
