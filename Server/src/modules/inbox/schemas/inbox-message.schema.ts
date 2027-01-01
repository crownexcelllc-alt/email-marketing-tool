import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { MESSAGE_DIRECTION_VALUES, MessageDirection } from '../constants/inbox.enums';

/**
 * One email in the reply inbox — either a prospect's incoming reply or an
 * outgoing reply we sent back. Messages sharing a `threadId` form a conversation.
 */
@Schema({ timestamps: true, collection: 'inbox_messages' })
export class InboxMessage {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', required: true, index: true })
  workspaceId!: Types.ObjectId;

  /** The connected mailbox this message was received in / sent from. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'SenderAccount', required: true, index: true })
  senderAccountId!: Types.ObjectId;

  @Prop({ required: true, enum: MESSAGE_DIRECTION_VALUES })
  direction!: MessageDirection;

  /** Stable grouping key for a conversation (normalized subject + prospect). */
  @Prop({ required: true, index: true })
  threadId!: string;

  /** RFC Message-ID, used to dedupe incoming mail. */
  @Prop({ type: String, default: null })
  messageId!: string | null;

  @Prop({ type: String, default: null })
  inReplyTo!: string | null;

  @Prop({ type: [String], default: [] })
  references!: string[];

  /** The prospect's address (incoming "from" / outgoing "to") — the lead. */
  @Prop({ required: true, lowercase: true, trim: true, index: true })
  prospectEmail!: string;

  /** The prospect's display name, carried on every message in the thread. */
  @Prop({ type: String, default: '' })
  prospectName!: string;

  @Prop({ type: String, default: '' })
  fromAddress!: string;

  @Prop({ type: String, default: '' })
  fromName!: string;

  @Prop({ type: String, default: '' })
  toAddress!: string;

  @Prop({ type: String, default: '' })
  subject!: string;

  @Prop({ type: String, default: '' })
  textBody!: string;

  /** Original rich HTML body for outgoing campaign emails, when available. */
  @Prop({ type: String, default: null })
  htmlBody!: string | null;

  @Prop({ type: String, default: '' })
  snippet!: string;

  @Prop({ required: true, index: true })
  receivedAt!: Date;

  /** Unread only applies to incoming mail; outgoing is stored already read. */
  @Prop({ type: Boolean, default: false })
  read!: boolean;

  /** Linked contact when the prospect matches one in this workspace. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Contact', default: null })
  contactId!: Types.ObjectId | null;

  @Prop({ type: Boolean, default: false })
  aiGenerated!: boolean;

  /**
   * When this outgoing message is due to be sent (scheduled mail only).
   * `receivedAt` holds the due time while the message is pending; it is
   * reset to the actual send time once the job runs.
   */
  @Prop({ type: Date, default: null, index: true })
  scheduledFor!: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type InboxMessageDocument = HydratedDocument<InboxMessage>;
export const InboxMessageSchema = SchemaFactory.createForClass(InboxMessage);

// Dedupe incoming mail per mailbox by Message-ID (sparse: outgoing may lack one).
InboxMessageSchema.index(
  { workspaceId: 1, senderAccountId: 1, messageId: 1 },
  {
    unique: true,
    partialFilterExpression: { messageId: { $type: 'string' } },
  },
);

// Thread listing: newest activity first within a workspace.
InboxMessageSchema.index({ workspaceId: 1, threadId: 1, receivedAt: -1 });
