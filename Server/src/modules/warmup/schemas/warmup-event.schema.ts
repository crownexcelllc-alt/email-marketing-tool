import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { WARMUP_EVENT_TYPE_VALUES, WarmupEventType } from '../constants/warmup.enums';

/**
 * One row per warmup interaction (send, inbox receipt, spam rescue, reply, or a
 * failure). These rows drive the per-sender ramp accounting and the inbox-vs-spam
 * deliverability score shown in the UI.
 */
@Schema({ timestamps: true, collection: 'warmup_events' })
export class WarmupEvent {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', required: true, index: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'SenderAccount', required: true, index: true })
  senderAccountId!: Types.ObjectId;

  /** The other sender account involved (recipient of a send, author of a receipt). */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'SenderAccount', default: null })
  peerAccountId!: Types.ObjectId | null;

  @Prop({ required: true, enum: WARMUP_EVENT_TYPE_VALUES, index: true })
  eventType!: WarmupEventType;

  @Prop({ default: '' })
  detail!: string;

  /** Subject line of the warmup email this event refers to (when known). */
  @Prop({ default: '' })
  subject!: string;

  /** Counterpart address: the recipient of a send, or the author of a receipt. */
  @Prop({ default: '' })
  peerEmail!: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export type WarmupEventDocument = HydratedDocument<WarmupEvent>;
export const WarmupEventSchema = SchemaFactory.createForClass(WarmupEvent);

WarmupEventSchema.index({ senderAccountId: 1, eventType: 1, createdAt: -1 });
