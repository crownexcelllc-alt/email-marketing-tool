import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/** How long activity logs are kept before MongoDB deletes them. */
export const ACTIVITY_LOG_RETENTION_DAYS = 90;

export enum ActivityLogSource {
  /** Something a person did through the app (an API request). */
  HTTP = 'http',
  /** Something the background workers did (sending, campaign state changes). */
  SYSTEM = 'system',
}

export enum ActivityLogLevel {
  INFO = 'info',
  WARNING = 'warning',
  ERROR = 'error',
}

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'activity_logs' })
export class ActivityLog {
  @Prop({ required: true, enum: ActivityLogSource, default: ActivityLogSource.HTTP })
  source!: ActivityLogSource;

  @Prop({ required: true, enum: ActivityLogLevel, default: ActivityLogLevel.INFO })
  level!: ActivityLogLevel;

  /** Feature area, e.g. auth, campaigns, contacts, admin. */
  @Prop({ required: true, trim: true })
  category!: string;

  /** Human-readable description, e.g. "Campaign launched". */
  @Prop({ required: true, trim: true })
  action!: string;

  @Prop({ required: true })
  success!: boolean;

  @Prop({ type: Types.ObjectId })
  userId?: Types.ObjectId;

  @Prop({ trim: true, lowercase: true })
  userEmail?: string;

  @Prop({ type: Types.ObjectId })
  workspaceId?: Types.ObjectId;

  @Prop()
  method?: string;

  @Prop()
  path?: string;

  @Prop()
  statusCode?: number;

  @Prop()
  durationMs?: number;

  @Prop()
  ip?: string;

  @Prop()
  userAgent?: string;

  @Prop()
  errorCode?: string;

  @Prop()
  errorMessage?: string;

  /** Small, non-sensitive context (ids, counts). Never request bodies or secrets. */
  @Prop({ type: Object })
  details?: Record<string, unknown>;

  createdAt!: Date;
}

export type ActivityLogDocument = HydratedDocument<ActivityLog>;
export const ActivityLogSchema = SchemaFactory.createForClass(ActivityLog);

ActivityLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: ACTIVITY_LOG_RETENTION_DAYS * 24 * 60 * 60 },
);
ActivityLogSchema.index({ createdAt: -1 });
ActivityLogSchema.index({ userId: 1, createdAt: -1 });
ActivityLogSchema.index({ workspaceId: 1, createdAt: -1 });
ActivityLogSchema.index({ category: 1, createdAt: -1 });
ActivityLogSchema.index({ success: 1, createdAt: -1 });
