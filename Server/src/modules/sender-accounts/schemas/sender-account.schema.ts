import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  EMAIL_HEALTH_STATUS_VALUES,
  EMAIL_PROVIDER_VALUES,
  SenderAccountStatus,
  SenderChannelType,
  SenderHealthStatus,
  SenderQualityStatus,
  SENDER_CHANNEL_VALUES,
  SENDER_STATUS_VALUES,
  WHATSAPP_QUALITY_STATUS_VALUES,
} from '../constants/sender-account.enums';
import {
  WARMUP_STATUS_VALUES,
  WarmupStatus,
} from '../../warmup/constants/warmup.enums';

@Schema({ _id: false })
export class SenderSecrets {
  @Prop({ type: String, select: false, default: null })
  smtpPassEncrypted!: string | null;

  @Prop({ type: String, select: false, default: null })
  accessTokenEncrypted!: string | null;

  @Prop({ type: String, select: false, default: null })
  webhookVerifyTokenEncrypted!: string | null;

  @Prop({ type: String, select: false, default: null })
  imapPassEncrypted!: string | null;
}

/**
 * Optional IMAP access for an email sender. Required only for the full warmup
 * loop (rescue warmup mail from spam, mark it read/important, auto-reply).
 */
@Schema({ _id: false })
export class ImapSenderConfig {
  @Prop({ required: true, trim: true })
  imapHost!: string;

  @Prop({ required: true, min: 1, max: 65535, default: 993 })
  imapPort!: number;

  @Prop({ required: true, default: true })
  imapSecure!: boolean;

  @Prop({ required: true, trim: true })
  imapUser!: string;
}

/** Per-sender warmup counters, surfaced in the warmup dashboard. */
@Schema({ _id: false })
export class WarmupStats {
  @Prop({ required: true, min: 0, default: 0 })
  totalSent!: number;

  @Prop({ required: true, min: 0, default: 0 })
  totalReceivedInbox!: number;

  @Prop({ required: true, min: 0, default: 0 })
  totalRescuedFromSpam!: number;

  @Prop({ required: true, min: 0, default: 0 })
  totalReplied!: number;

  /** 0-100: share of received warmup mail that landed straight in the inbox. */
  @Prop({ required: true, min: 0, max: 100, default: 100 })
  deliverabilityScore!: number;

  @Prop({ type: Date, default: null })
  lastCycleAt!: Date | null;

  @Prop({ type: Date, default: null })
  lastScanAt!: Date | null;
}

/** Warmup configuration + ramp state for an email sender. */
@Schema({ _id: false })
export class WarmupConfig {
  @Prop({ required: true, default: false })
  enabled!: boolean;

  @Prop({ required: true, enum: WARMUP_STATUS_VALUES, default: WarmupStatus.INACTIVE })
  status!: WarmupStatus;

  @Prop({ type: Date, default: null })
  startedAt!: Date | null;

  @Prop({ required: true, min: 1, default: 4 })
  rampStartVolume!: number;

  @Prop({ required: true, min: 1, default: 3 })
  rampIncrementPerDay!: number;

  @Prop({ required: true, min: 1, default: 40 })
  maxDailyVolume!: number;

  @Prop({ required: true, min: 0, max: 100, default: 35 })
  replyRatePercent!: number;

  @Prop({ type: WarmupStats, default: () => ({}) })
  stats!: WarmupStats;
}

@Schema({ _id: false })
export class EmailSenderConfig {
  @Prop({ required: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, enum: EMAIL_PROVIDER_VALUES })
  providerType!: string;

  @Prop({ required: true, trim: true })
  smtpHost!: string;

  @Prop({ required: true, min: 1, max: 65535 })
  smtpPort!: number;

  @Prop({ required: true, trim: true })
  smtpUser!: string;

  @Prop({ required: true, default: false })
  secure!: boolean;

  @Prop({ required: true, min: 1, default: 1000 })
  dailyLimit!: number;

  @Prop({ required: true, min: 1, default: 100 })
  hourlyLimit!: number;

  @Prop({ required: true, min: 0, default: 1 })
  minDelaySeconds!: number;

  @Prop({ required: true, min: 0, default: 5 })
  maxDelaySeconds!: number;

  @Prop({ required: true, enum: EMAIL_HEALTH_STATUS_VALUES, default: SenderHealthStatus.UNKNOWN })
  healthStatus!: SenderHealthStatus;
}

@Schema({ _id: false })
export class WhatsappSenderConfig {
  @Prop({ required: true, trim: true })
  phoneNumber!: string;

  @Prop({ required: true, trim: true })
  businessAccountId!: string;

  @Prop({ required: true, trim: true })
  phoneNumberId!: string;

  @Prop({
    required: true,
    enum: WHATSAPP_QUALITY_STATUS_VALUES,
    default: SenderQualityStatus.UNKNOWN,
  })
  qualityStatus!: SenderQualityStatus;
}

@Schema({ timestamps: true, collection: 'sender_accounts' })
export class SenderAccount {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Workspace', required: true, index: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null, index: true })
  createdBy!: Types.ObjectId | null;

  @Prop({ required: true, trim: true, minlength: 2, maxlength: 120 })
  name!: string;

  @Prop({ required: true, enum: SENDER_CHANNEL_VALUES, index: true })
  channelType!: SenderChannelType;

  @Prop({
    required: true,
    enum: SENDER_STATUS_VALUES,
    default: SenderAccountStatus.ACTIVE,
    index: true,
  })
  status!: SenderAccountStatus;

  @Prop({ type: Date, default: null })
  lastTestedAt!: Date | null;

  @Prop({ type: EmailSenderConfig, default: null })
  email!: EmailSenderConfig | null;

  @Prop({ type: WhatsappSenderConfig, default: null })
  whatsapp!: WhatsappSenderConfig | null;

  @Prop({ type: ImapSenderConfig, default: null })
  imap!: ImapSenderConfig | null;

  @Prop({ type: WarmupConfig, default: null })
  warmup!: WarmupConfig | null;

  @Prop({ type: SenderSecrets, default: () => ({}) })
  secrets!: SenderSecrets;

  createdAt?: Date;
  updatedAt?: Date;
}

export type SenderAccountDocument = HydratedDocument<SenderAccount>;
export const SenderAccountSchema = SchemaFactory.createForClass(SenderAccount);

SenderAccountSchema.index(
  { workspaceId: 1, channelType: 1, 'email.email': 1 },
  {
    unique: true,
    partialFilterExpression: {
      channelType: SenderChannelType.EMAIL,
      'email.email': { $exists: true },
    },
  },
);

SenderAccountSchema.index(
  { workspaceId: 1, channelType: 1, 'whatsapp.phoneNumberId': 1 },
  {
    unique: true,
    partialFilterExpression: {
      channelType: SenderChannelType.WHATSAPP,
      'whatsapp.phoneNumberId': { $exists: true },
    },
  },
);
