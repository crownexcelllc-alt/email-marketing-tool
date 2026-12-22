import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  EMAIL_DELIVERABILITY_VALUES,
  EmailDeliverability,
} from '../constants/email-verification.enums';

/**
 * Most recent verification result for an address in a workspace. One row per
 * email (upserted), so the "recent checks" history never fills with duplicates.
 */
@Schema({ timestamps: true, collection: 'email_verification_logs' })
export class EmailVerificationLog {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', required: true, index: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null, index: true })
  createdBy!: Types.ObjectId | null;

  @Prop({ required: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, enum: EMAIL_DELIVERABILITY_VALUES })
  deliverability!: EmailDeliverability;

  @Prop({ type: String, default: '' })
  reason!: string;

  @Prop({ type: Number, default: 0 })
  score!: number;

  /** How many times this address has been checked (lifetime). */
  @Prop({ type: Number, default: 1 })
  checkCount!: number;

  @Prop({ required: true, index: true })
  lastCheckedAt!: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type EmailVerificationLogDocument = HydratedDocument<EmailVerificationLog>;
export const EmailVerificationLogSchema = SchemaFactory.createForClass(EmailVerificationLog);

// One row per address per workspace; newest-checked surfaces first.
EmailVerificationLogSchema.index({ workspaceId: 1, email: 1 }, { unique: true });
EmailVerificationLogSchema.index({ workspaceId: 1, lastCheckedAt: -1 });
