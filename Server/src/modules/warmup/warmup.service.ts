import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { ImapFlow } from 'imapflow';
import { Model, Types } from 'mongoose';
import { createTransport } from 'nodemailer';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  SenderAccountStatus,
  SenderChannelType,
} from '../sender-accounts/constants/sender-account.enums';
import {
  SenderAccount,
  SenderAccountDocument,
} from '../sender-accounts/schemas/sender-account.schema';
import { SenderAccountSecretsService } from '../sender-accounts/sender-account-secrets.service';
import {
  WARMUP_CYCLE_INTERVAL_MINUTES,
  WARMUP_DEFAULTS,
  WARMUP_HEADER,
  WARMUP_JOB_NAMES,
  WARMUP_QUEUE_NAME,
  WARMUP_SCAN_LOOKBACK_DAYS,
  WARMUP_SPAM_FOLDER_CANDIDATES,
  WarmupEventType,
  WarmupStatus,
} from './constants/warmup.enums';
import { UpdateWarmupDto } from './dto/update-warmup.dto';
import { WarmupEvent } from './schemas/warmup-event.schema';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { appendOwnerScope } from '../workspaces/constants/workspace-data-access';

interface WarmupSendPayload {
  senderAccountId: string;
  peerAccountId: string;
}

interface WarmupScanPayload {
  senderAccountId: string;
}

/** One row of the live activity feed shown under the warm-up inboxes table. */
export interface WarmupActivityItem {
  id: string;
  eventType: WarmupEventType;
  detail: string;
  createdAt: string;
  senderName: string;
  senderEmail: string | null;
  peerName: string | null;
}

/** From-address + subject captured while scanning a mailbox. */
interface WarmupMailMeta {
  from: string;
  subject: string;
}

/** One message row in a mailbox's Outgoing/Incoming view. */
export interface WarmupMailItem {
  id: string;
  eventType: WarmupEventType;
  subject: string;
  peerName: string | null;
  peerEmail: string | null;
  detail: string;
  createdAt: string;
}

/** A single mailbox's warm-up mail, split by direction. */
export interface WarmupMailbox {
  senderId: string;
  senderName: string;
  senderEmail: string | null;
  outgoing: WarmupMailItem[];
  incoming: WarmupMailItem[];
}

/** Natural-sounding warmup content. Subject + body are picked at random and a
 *  unique tag is appended so no two warmup emails are byte-identical. */
const WARMUP_SUBJECTS = [
  'Quick question about next week',
  'Following up on our chat',
  'Re: the proposal draft',
  'Notes from today',
  'Catching up',
  'Schedule for Thursday',
  'That document you asked for',
  'Thoughts on the plan',
];

const WARMUP_BODIES = [
  'Hi,\n\nJust wanted to follow up on this — let me know your thoughts when you get a chance.\n\nThanks!',
  'Hello,\n\nThanks for the update earlier. I think we are on the right track. Talk soon.',
  'Hey,\n\nAppreciate you getting back to me. I will send over the rest of the details shortly.',
  'Hi there,\n\nHope your week is going well. Let me know if you need anything from my side.',
  'Hello,\n\nGot it, thanks. I will review and circle back with any questions.',
];

@Injectable()
export class WarmupService {
  private readonly logger = new Logger(WarmupService.name);

  constructor(
    @InjectModel(SenderAccount.name)
    private readonly senderAccountModel: Model<SenderAccount>,
    @InjectModel(WarmupEvent.name)
    private readonly warmupEventModel: Model<WarmupEvent>,
    @InjectQueue(WARMUP_QUEUE_NAME)
    private readonly warmupQueue: Queue,
    private readonly secretsService: SenderAccountSecretsService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Public API (called from the controller)
  // ---------------------------------------------------------------------------

  async getOverview(authUser: AuthUser): Promise<{
    poolSize: number;
    enabledCount: number;
    imapCount: number;
    cycleIntervalMinutes: number;
    senders: ReturnType<WarmupService['toWarmupSenderView']>[];
    canRunFullLoop: boolean;
  }> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const senderFilter: Record<string, unknown> = {
      workspaceId,
      channelType: SenderChannelType.EMAIL,
    };
    await this.applyWarmupVisibility(senderFilter, workspaceId, authUser);
    const senders = await this.senderAccountModel
      .find(senderFilter)
      .sort({ createdAt: -1 })
      .exec();

    const views = senders.map((s) => this.toWarmupSenderView(s));
    const enabled = views.filter((v) => v.enabled);
    const withImap = views.filter((v) => v.hasImap);

    return {
      poolSize: enabled.length,
      enabledCount: enabled.length,
      imapCount: withImap.length,
      cycleIntervalMinutes: WARMUP_CYCLE_INTERVAL_MINUTES,
      // The seed pool needs at least two enabled senders to email each other.
      canRunFullLoop: enabled.length >= 2,
      senders: views,
    };
  }

  /**
   * Recent warm-up activity for the workspace (newest first) — drives the live
   * log under the inboxes table so the user can watch sends, receipts, spam
   * rescues, replies and failures as they happen.
   */
  async listEvents(authUser: AuthUser, limit = 50): Promise<WarmupActivityItem[]> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const capped = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
    const senderFilter: Record<string, unknown> = { workspaceId };
    await this.applyWarmupVisibility(senderFilter, workspaceId, authUser);
    const visibleSenderIds = await this.senderAccountModel.find(senderFilter).distinct('_id').exec();
    if (visibleSenderIds.length === 0) return [];

    const events = await this.warmupEventModel
      .find({ workspaceId, senderAccountId: { $in: visibleSenderIds } })
      .sort({ createdAt: -1 })
      .limit(capped)
      .lean()
      .exec();

    // Resolve sender + peer display names in a single lookup.
    const ids = new Set<string>();
    for (const event of events) {
      ids.add(String(event.senderAccountId));
      if (event.peerAccountId) ids.add(String(event.peerAccountId));
    }

    const senders = await this.senderAccountModel
      .find({ _id: { $in: [...ids].map((id) => new Types.ObjectId(id)) } })
      .select('name email.email')
      .lean()
      .exec();

    const infoById = new Map<string, { name: string; email: string | null }>();
    for (const sender of senders) {
      infoById.set(String(sender._id), {
        name: sender.name,
        email: sender.email?.email ?? null,
      });
    }

    return events.map((event) => {
      const sender = infoById.get(String(event.senderAccountId));
      const peer = event.peerAccountId ? infoById.get(String(event.peerAccountId)) : null;
      return {
        id: String(event._id),
        eventType: event.eventType,
        detail: event.detail ?? '',
        createdAt: (event.createdAt ?? new Date()).toISOString(),
        senderName: sender?.name ?? 'Unknown sender',
        senderEmail: sender?.email ?? null,
        peerName: peer?.name ?? null,
      };
    });
  }

  /** One mailbox's warm-up mail, split into Outgoing (sends/replies) and
   *  Incoming (inbox receipts + spam rescues). Powers the per-inbox detail view. */
  async listMailbox(
    senderAccountId: string,
    authUser: AuthUser,
    limit = 50,
  ): Promise<WarmupMailbox> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const senderFilter: Record<string, unknown> = {
        _id: this.toObjectId(senderAccountId),
        workspaceId,
        channelType: SenderChannelType.EMAIL,
      };
    await this.applyWarmupVisibility(senderFilter, workspaceId, authUser);
    const sender = await this.senderAccountModel
      .findOne(senderFilter)
      .select('name email.email')
      .lean()
      .exec();

    if (!sender) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SENDER_ACCOUNT_NOT_FOUND',
        'Email sender account not found',
      );
    }

    const capped = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
    const OUTGOING = [WarmupEventType.SENT, WarmupEventType.REPLIED, WarmupEventType.SEND_FAILED];
    const INCOMING = [WarmupEventType.RECEIVED_INBOX, WarmupEventType.RESCUED_FROM_SPAM];

    const [outgoingEvents, incomingEvents] = await Promise.all([
      this.warmupEventModel
        .find({ workspaceId, senderAccountId: sender._id, eventType: { $in: OUTGOING } })
        .sort({ createdAt: -1 })
        .limit(capped)
        .lean()
        .exec(),
      this.warmupEventModel
        .find({ workspaceId, senderAccountId: sender._id, eventType: { $in: INCOMING } })
        .sort({ createdAt: -1 })
        .limit(capped)
        .lean()
        .exec(),
    ]);

    // Resolve any peer account names in one lookup (SENT events carry a peer id).
    const peerIds = new Set<string>();
    for (const event of [...outgoingEvents, ...incomingEvents]) {
      if (event.peerAccountId) peerIds.add(String(event.peerAccountId));
    }
    const peers = peerIds.size
      ? await this.senderAccountModel
          .find({ _id: { $in: [...peerIds].map((id) => new Types.ObjectId(id)) } })
          .select('name')
          .lean()
          .exec()
      : [];
    const nameById = new Map<string, string>();
    for (const peer of peers) nameById.set(String(peer._id), peer.name);

    type LeanEvent = (typeof outgoingEvents)[number];
    const toItem = (event: LeanEvent): WarmupMailItem => ({
      id: String(event._id),
      eventType: event.eventType,
      subject: event.subject ?? '',
      peerName: event.peerAccountId ? (nameById.get(String(event.peerAccountId)) ?? null) : null,
      peerEmail: event.peerEmail || null,
      detail: event.detail ?? '',
      createdAt: (event.createdAt ?? new Date()).toISOString(),
    });

    return {
      senderId: String(sender._id),
      senderName: sender.name,
      senderEmail: sender.email?.email ?? null,
      outgoing: outgoingEvents.map(toItem),
      incoming: incomingEvents.map(toItem),
    };
  }

  async updateConfig(
    senderAccountId: string,
    dto: UpdateWarmupDto,
    authUser: AuthUser,
  ): Promise<ReturnType<WarmupService['toWarmupSenderView']>> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const accountFilter: Record<string, unknown> = {
        _id: this.toObjectId(senderAccountId),
        workspaceId,
        channelType: SenderChannelType.EMAIL,
      };
    await this.applyWarmupVisibility(accountFilter, workspaceId, authUser);
    const account = await this.senderAccountModel
      .findOne(accountFilter)
      .select('+secrets.imapPassEncrypted')
      .exec();

    if (!account) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SENDER_ACCOUNT_NOT_FOUND',
        'Email sender account not found',
      );
    }

    const warmup = account.warmup ?? this.defaultWarmupConfig();

    if (dto.enabled !== undefined) {
      if (dto.enabled && !warmup.enabled) {
        warmup.startedAt = warmup.startedAt ?? new Date();
        warmup.status = WarmupStatus.RAMPING;
      }
      if (!dto.enabled) {
        warmup.status = WarmupStatus.PAUSED;
      }
      warmup.enabled = dto.enabled;
    }

    if (dto.rampStartVolume !== undefined) warmup.rampStartVolume = dto.rampStartVolume;
    if (dto.rampIncrementPerDay !== undefined) {
      warmup.rampIncrementPerDay = dto.rampIncrementPerDay;
    }
    if (dto.maxDailyVolume !== undefined) warmup.maxDailyVolume = dto.maxDailyVolume;
    if (dto.replyRatePercent !== undefined) warmup.replyRatePercent = dto.replyRatePercent;

    account.warmup = warmup;

    // IMAP credentials (optional). All four connection fields are needed together.
    const imapFieldsProvided =
      dto.imapHost !== undefined ||
      dto.imapPort !== undefined ||
      dto.imapSecure !== undefined ||
      dto.imapUser !== undefined ||
      dto.imapPass !== undefined;

    if (imapFieldsProvided) {
      const current = account.imap ?? {
        imapHost: '',
        imapPort: 993,
        imapSecure: true,
        imapUser: '',
      };
      account.imap = {
        imapHost: dto.imapHost ?? current.imapHost,
        imapPort: dto.imapPort ?? current.imapPort,
        imapSecure: dto.imapSecure ?? current.imapSecure,
        imapUser: dto.imapUser ?? current.imapUser,
      };
      if (dto.imapPass !== undefined) {
        account.secrets.imapPassEncrypted = this.secretsService.encrypt(dto.imapPass);
      }
    }

    await account.save();
    return this.toWarmupSenderView(account);
  }

  async testImap(
    senderAccountId: string,
    authUser: AuthUser,
  ): Promise<{ result: 'passed'; folders: string[]; spamFolder: string | null }> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const accountFilter: Record<string, unknown> = {
      _id: this.toObjectId(senderAccountId),
      workspaceId,
      channelType: SenderChannelType.EMAIL,
    };
    await this.applyWarmupVisibility(accountFilter, workspaceId, authUser);
    const account = await this.senderAccountModel
      .findOne(accountFilter)
      .select('+secrets.imapPassEncrypted')
      .exec();

    if (!account || !account.imap || !account.secrets?.imapPassEncrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'IMAP_NOT_CONFIGURED',
        'IMAP host, user and password must be saved before testing',
      );
    }

    const client = this.buildImapClient(account);
    try {
      await client.connect();
      const boxes = await client.list();
      const folders = boxes.map((b: { path: string }) => b.path);
      const spamFolder = this.pickSpamFolder(boxes);
      return { result: 'passed', folders, spamFolder };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'IMAP connection failed';
      throw new AppException(HttpStatus.BAD_REQUEST, 'IMAP_TEST_FAILED', message);
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  /** Manually kick off one warmup cycle for the caller's workspace. */
  async runNow(authUser: AuthUser): Promise<{ sendJobs: number; scanJobs: number }> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    if (access.dataAccess.warmup === 'own') {
      throw new AppException(HttpStatus.FORBIDDEN, 'WARMUP_SCOPE_REQUIRES_ALL_RECORDS', 'Running the full warm-up cycle requires All records access.');
    }
    return this.planWorkspace(workspaceId);
  }

  // ---------------------------------------------------------------------------
  // Engine (called from the warmup queue processor)
  // ---------------------------------------------------------------------------

  /** Ensure a repeatable cycle job exists so warmup runs on its own cadence. */
  async ensureScheduler(): Promise<void> {
    const everyMs = WARMUP_CYCLE_INTERVAL_MINUTES * 60 * 1000;
    await this.warmupQueue.upsertJobScheduler(
      'warmup-cycle-scheduler',
      { every: everyMs },
      { name: WARMUP_JOB_NAMES.CYCLE, data: {} },
    );
    this.logger.log(`Warmup cycle scheduler ensured (every ${WARMUP_CYCLE_INTERVAL_MINUTES}m).`);
  }

  /** Plan the current cycle for every workspace that has warmup enabled. */
  async runGlobalCycle(): Promise<void> {
    const workspaceIds = await this.senderAccountModel.distinct('workspaceId', {
      channelType: SenderChannelType.EMAIL,
      status: SenderAccountStatus.ACTIVE,
      'warmup.enabled': true,
    });

    for (const workspaceId of workspaceIds) {
      try {
        await this.planWorkspace(workspaceId as Types.ObjectId);
      } catch (error) {
        this.logger.warn(
          `Warmup planning failed for workspace=${String(workspaceId)}: ${
            error instanceof Error ? error.message : error
          }`,
        );
      }
    }
  }

  /** Decide how many warmup emails each sender should send this cycle, then
   *  enqueue the send + scan jobs (spread out with random delays). */
  async planWorkspace(
    workspaceId: Types.ObjectId,
  ): Promise<{ sendJobs: number; scanJobs: number }> {
    const pool = await this.senderAccountModel
      .find({
        workspaceId,
        channelType: SenderChannelType.EMAIL,
        status: SenderAccountStatus.ACTIVE,
        'warmup.enabled': true,
      })
      .exec();

    if (pool.length < 2) {
      this.logger.warn(
        `Warmup pool for workspace=${workspaceId.toString()} has ${pool.length} sender(s); need at least 2.`,
      );
      return { sendJobs: 0, scanJobs: 0 };
    }

    const cycleWindowMs = WARMUP_CYCLE_INTERVAL_MINUTES * 60 * 1000;
    const dayStart = this.startOfUtcDay(new Date());
    const fractionOfDay = Math.min(1, (Date.now() - dayStart.getTime()) / (24 * 60 * 60 * 1000));

    let sendJobs = 0;
    let scanJobs = 0;

    for (const sender of pool) {
      const warmup = sender.warmup!;
      const target = this.computeDailyTarget(warmup);
      const sentToday = await this.countSentToday(sender._id, dayStart);
      const desiredByNow = Math.ceil(target * fractionOfDay);
      const toSend = Math.max(0, Math.min(desiredByNow - sentToday, target - sentToday));

      for (let i = 0; i < toSend; i++) {
        const peer = this.pickPeer(pool, sender._id);
        if (!peer) continue;
        const delay = Math.floor(Math.random() * cycleWindowMs);
        await this.warmupQueue.add(
          WARMUP_JOB_NAMES.SEND,
          { senderAccountId: sender._id.toString(), peerAccountId: peer._id.toString() },
          { delay, removeOnComplete: 500, removeOnFail: 500 },
        );
        sendJobs++;
      }

      // Scan this sender's own mailbox (rescue + reply) if IMAP is configured.
      if (sender.imap) {
        const delay = Math.floor(Math.random() * cycleWindowMs);
        await this.warmupQueue.add(
          WARMUP_JOB_NAMES.SCAN,
          { senderAccountId: sender._id.toString() },
          { delay, removeOnComplete: 500, removeOnFail: 500 },
        );
        scanJobs++;
      }

      // Reflect ramp progress on the sender.
      const status = target >= warmup.maxDailyVolume ? WarmupStatus.ACTIVE : WarmupStatus.RAMPING;
      await this.senderAccountModel
        .updateOne(
          { _id: sender._id },
          { $set: { 'warmup.status': status, 'warmup.stats.lastCycleAt': new Date() } },
        )
        .exec();
    }

    this.logger.log(
      `Warmup planned workspace=${workspaceId.toString()} sendJobs=${sendJobs} scanJobs=${scanJobs}`,
    );
    return { sendJobs, scanJobs };
  }

  /** Send one warmup email from sender → peer over SMTP. */
  async sendOneWarmup(payload: WarmupSendPayload): Promise<void> {
    const sender = await this.loadWithSmtp(payload.senderAccountId);
    const peer = await this.senderAccountModel.findById(payload.peerAccountId).exec();

    if (!sender?.email || !peer?.email) {
      return;
    }

    const subject = this.pick(WARMUP_SUBJECTS);
    const tag = Math.random().toString(36).slice(2, 10);
    const body = `${this.pick(WARMUP_BODIES)}\n\n— ref:${tag}`;

    try {
      const transporter = this.buildSmtpTransport(sender);
      await transporter.sendMail({
        from: `"${sender.name}" <${sender.email.email}>`,
        to: peer.email.email,
        subject,
        text: body,
        headers: { [WARMUP_HEADER]: sender.workspaceId.toString() },
      });

      await this.recordEvent(sender, WarmupEventType.SENT, peer._id, '', {
        subject,
        peerEmail: peer.email.email,
      });
      await this.senderAccountModel
        .updateOne({ _id: sender._id }, { $inc: { 'warmup.stats.totalSent': 1 } })
        .exec();

      // Scan the recipient shortly after, so the received mail shows up without
      // waiting for the next staggered cycle scan. Deduped per ~2-minute bucket
      // so a burst of sends to the same inbox triggers just one prompt scan.
      if (peer.imap) {
        const bucket = Math.floor(Date.now() / 120_000);
        await this.warmupQueue.add(
          WARMUP_JOB_NAMES.SCAN,
          { senderAccountId: peer._id.toString() },
          {
            delay: 60_000,
            jobId: `warmup-scan-soon-${peer._id.toString()}-${bucket}`,
            removeOnComplete: 500,
            removeOnFail: 500,
          },
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'warmup send failed';
      this.logger.warn(`Warmup send failed sender=${payload.senderAccountId}: ${message}`);
      await this.recordEvent(sender, WarmupEventType.SEND_FAILED, peer._id, message, {
        subject,
        peerEmail: peer.email.email,
      });
    }
  }

  /** Scan a sender's own mailbox: rescue warmup mail from spam, mark it
   *  read/important, and reply to a share of it. */
  async scanOneInbox(payload: WarmupScanPayload): Promise<void> {
    const sender = await this.loadWithImap(payload.senderAccountId);
    if (!sender?.email || !sender.imap || !sender.secrets?.imapPassEncrypted) {
      return;
    }

    const since = new Date(Date.now() - WARMUP_SCAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const token = sender.workspaceId.toString();
    const replyRate = sender.warmup?.replyRatePercent ?? WARMUP_DEFAULTS.replyRatePercent;

    const client = this.buildImapClient(sender);
    const inboxMessages: WarmupMailMeta[] = [];
    const rescuedMessages: WarmupMailMeta[] = [];
    let repliedCount = 0;

    try {
      await client.connect();

      // 1) Inbox: mark warmup mail read + flagged, and reply to some of it.
      const inboxLock = await client.getMailboxLock('INBOX');
      try {
        // Only *unseen* warm-up mail, so repeated/prompt scans don't re-count or
        // re-reply to messages already handled. We mark them \Seen below.
        const uids = (await client.search(
          { header: { [WARMUP_HEADER]: token }, since, seen: false },
          { uid: true },
        )) as number[] | false;

        for (const uid of (uids || []).slice(-50)) {
          const msg = await client.fetchOne(uid, { envelope: true }, { uid: true });
          await client.messageFlagsAdd(uid, ['\\Seen', '\\Flagged'], { uid: true });

          const fromAddr = msg ? msg.envelope?.from?.[0]?.address : undefined;
          const subject = msg ? msg.envelope?.subject : undefined;
          inboxMessages.push({ from: fromAddr ?? '', subject: subject ?? '' });

          if (fromAddr && Math.random() * 100 < replyRate) {
            const replied = await this.sendReply(sender, fromAddr, subject ?? 'Re:');
            if (replied) repliedCount++;
          }
        }
      } finally {
        inboxLock.release();
      }

      // 2) Spam/Junk: move any warmup mail back into the inbox (the rescue).
      const boxes = await client.list();
      const spamFolder = this.pickSpamFolder(boxes);
      if (spamFolder) {
        const spamLock = await client.getMailboxLock(spamFolder);
        try {
          const uids = (await client.search(
            { header: { [WARMUP_HEADER]: token }, since },
            { uid: true },
          )) as number[] | false;

          if (uids && uids.length) {
            for (const uid of uids.slice(-50)) {
              const msg = await client.fetchOne(uid, { envelope: true }, { uid: true });
              rescuedMessages.push({
                from: msg ? (msg.envelope?.from?.[0]?.address ?? '') : '',
                subject: msg ? (msg.envelope?.subject ?? '') : '',
              });
            }
            await client.messageMove(uids, 'INBOX', { uid: true });
          }
        } finally {
          spamLock.release();
        }
      }

      await this.applyScanResults(sender, inboxMessages, rescuedMessages, repliedCount);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'warmup scan failed';
      this.logger.warn(`Warmup scan failed sender=${payload.senderAccountId}: ${message}`);
      await this.recordEvent(sender, WarmupEventType.SCAN_FAILED, null, message);
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private computeDailyTarget(warmup: NonNullable<SenderAccountDocument['warmup']>): number {
    if (!warmup.startedAt) {
      return warmup.rampStartVolume;
    }
    const days = Math.floor((Date.now() - warmup.startedAt.getTime()) / (24 * 60 * 60 * 1000));
    const target = warmup.rampStartVolume + days * warmup.rampIncrementPerDay;
    return Math.min(target, warmup.maxDailyVolume);
  }

  private async countSentToday(senderId: Types.ObjectId, dayStart: Date): Promise<number> {
    return this.warmupEventModel
      .countDocuments({
        senderAccountId: senderId,
        eventType: WarmupEventType.SENT,
        createdAt: { $gte: dayStart },
      })
      .exec();
  }

  private pickPeer(
    pool: SenderAccountDocument[],
    excludeId: Types.ObjectId,
  ): SenderAccountDocument | null {
    const candidates = pool.filter((s) => !s._id.equals(excludeId));
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  private async sendReply(
    sender: SenderAccountDocument,
    toAddress: string,
    originalSubject: string,
  ): Promise<boolean> {
    if (!sender.email) return false;
    const subject = originalSubject.toLowerCase().startsWith('re:')
      ? originalSubject
      : `Re: ${originalSubject}`;
    try {
      const transporter = this.buildSmtpTransport(sender);
      await transporter.sendMail({
        from: `"${sender.name}" <${sender.email.email}>`,
        to: toAddress,
        subject,
        text: 'Thanks — got it, that works for me. Appreciate the quick reply!',
        headers: { [WARMUP_HEADER]: sender.workspaceId.toString() },
      });
      await this.recordEvent(sender, WarmupEventType.REPLIED, null, '', {
        subject,
        peerEmail: toAddress,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async applyScanResults(
    sender: SenderAccountDocument,
    inboxMessages: WarmupMailMeta[],
    rescuedMessages: WarmupMailMeta[],
    repliedCount: number,
  ): Promise<void> {
    const inboxCount = inboxMessages.length;
    const rescuedCount = rescuedMessages.length;

    for (const msg of inboxMessages) {
      await this.recordEvent(sender, WarmupEventType.RECEIVED_INBOX, null, '', {
        subject: msg.subject,
        peerEmail: msg.from,
      });
    }
    for (const msg of rescuedMessages) {
      await this.recordEvent(sender, WarmupEventType.RESCUED_FROM_SPAM, null, '', {
        subject: msg.subject,
        peerEmail: msg.from,
      });
    }

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [inbox7d, rescued7d] = await Promise.all([
      this.warmupEventModel.countDocuments({
        senderAccountId: sender._id,
        eventType: WarmupEventType.RECEIVED_INBOX,
        createdAt: { $gte: since },
      }),
      this.warmupEventModel.countDocuments({
        senderAccountId: sender._id,
        eventType: WarmupEventType.RESCUED_FROM_SPAM,
        createdAt: { $gte: since },
      }),
    ]);

    const totalReceived = inbox7d + rescued7d;
    const deliverabilityScore =
      totalReceived > 0 ? Math.round((inbox7d / totalReceived) * 100) : 100;

    await this.senderAccountModel
      .updateOne(
        { _id: sender._id },
        {
          $inc: {
            'warmup.stats.totalReceivedInbox': inboxCount,
            'warmup.stats.totalRescuedFromSpam': rescuedCount,
            'warmup.stats.totalReplied': repliedCount,
          },
          $set: {
            'warmup.stats.deliverabilityScore': deliverabilityScore,
            'warmup.stats.lastScanAt': new Date(),
          },
        },
      )
      .exec();
  }

  private async recordEvent(
    sender: SenderAccountDocument,
    eventType: WarmupEventType,
    peerAccountId: Types.ObjectId | null,
    detail = '',
    extra: { subject?: string; peerEmail?: string } = {},
  ): Promise<void> {
    await this.warmupEventModel.create({
      workspaceId: sender.workspaceId,
      senderAccountId: sender._id,
      peerAccountId,
      eventType,
      detail: detail.slice(0, 300),
      subject: (extra.subject ?? '').slice(0, 200),
      peerEmail: (extra.peerEmail ?? '').slice(0, 200),
    });
  }

  private buildSmtpTransport(sender: SenderAccountDocument) {
    const encrypted = sender.secrets?.smtpPassEncrypted;
    if (!sender.email || !encrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'SMTP_CREDENTIALS_MISSING',
        'Sender SMTP credentials are missing',
      );
    }
    const pass = this.secretsService.decrypt(encrypted);
    return createTransport({
      host: sender.email.smtpHost,
      port: sender.email.smtpPort,
      secure: sender.email.smtpPort === 465,
      auth: { user: sender.email.smtpUser, pass },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });
  }

  private buildImapClient(sender: SenderAccountDocument): ImapFlow {
    const encrypted = sender.secrets?.imapPassEncrypted;
    if (!sender.imap || !encrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'IMAP_CREDENTIALS_MISSING',
        'Sender IMAP credentials are missing',
      );
    }
    const pass = this.secretsService.decrypt(encrypted);
    const client = new ImapFlow({
      host: sender.imap.imapHost,
      port: sender.imap.imapPort,
      secure: sender.imap.imapSecure,
      auth: { user: sender.imap.imapUser, pass },
      logger: false,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });
    // ImapFlow emits 'error' asynchronously (e.g. ETIMEDOUT on an idle socket);
    // without a listener Node treats it as uncaught and kills the process.
    client.on('error', () => undefined);
    return client;
  }

  private pickSpamFolder(boxes: Array<{ path: string; specialUse?: string }>): string | null {
    const special = boxes.find((b) => b.specialUse === '\\Junk');
    if (special) return special.path;

    for (const candidate of WARMUP_SPAM_FOLDER_CANDIDATES) {
      const match = boxes.find((b) => b.path === candidate || b.path.endsWith(`/${candidate}`));
      if (match) return match.path;
    }
    return null;
  }

  private async loadWithSmtp(id: string): Promise<SenderAccountDocument | null> {
    return this.senderAccountModel
      .findById(this.toObjectId(id))
      .select('+secrets.smtpPassEncrypted')
      .exec();
  }

  private async loadWithImap(id: string): Promise<SenderAccountDocument | null> {
    return this.senderAccountModel
      .findById(this.toObjectId(id))
      .select('+secrets.imapPassEncrypted +secrets.smtpPassEncrypted')
      .exec();
  }

  private defaultWarmupConfig(): NonNullable<SenderAccountDocument['warmup']> {
    return {
      enabled: false,
      status: WarmupStatus.INACTIVE,
      startedAt: null,
      rampStartVolume: WARMUP_DEFAULTS.rampStartVolume,
      rampIncrementPerDay: WARMUP_DEFAULTS.rampIncrementPerDay,
      maxDailyVolume: WARMUP_DEFAULTS.maxDailyVolume,
      replyRatePercent: WARMUP_DEFAULTS.replyRatePercent,
      stats: {
        totalSent: 0,
        totalReceivedInbox: 0,
        totalRescuedFromSpam: 0,
        totalReplied: 0,
        deliverabilityScore: 100,
        lastCycleAt: null,
        lastScanAt: null,
      },
    } as NonNullable<SenderAccountDocument['warmup']>;
  }

  private toWarmupSenderView(account: SenderAccountDocument) {
    const warmup = account.warmup;
    const dailyTarget = warmup ? this.computeDailyTarget(warmup) : 0;
    return {
      id: account.id as string,
      name: account.name,
      email: account.email?.email ?? null,
      status: account.status,
      enabled: Boolean(warmup?.enabled),
      warmupStatus: warmup?.status ?? WarmupStatus.INACTIVE,
      hasImap: Boolean(account.imap),
      imapHost: account.imap?.imapHost ?? null,
      imapPort: account.imap?.imapPort ?? null,
      imapSecure: account.imap?.imapSecure ?? true,
      imapUser: account.imap?.imapUser ?? null,
      startedAt: warmup?.startedAt ?? null,
      rampStartVolume: warmup?.rampStartVolume ?? WARMUP_DEFAULTS.rampStartVolume,
      rampIncrementPerDay: warmup?.rampIncrementPerDay ?? WARMUP_DEFAULTS.rampIncrementPerDay,
      maxDailyVolume: warmup?.maxDailyVolume ?? WARMUP_DEFAULTS.maxDailyVolume,
      replyRatePercent: warmup?.replyRatePercent ?? WARMUP_DEFAULTS.replyRatePercent,
      currentDailyTarget: dailyTarget,
      stats: {
        totalSent: warmup?.stats?.totalSent ?? 0,
        totalReceivedInbox: warmup?.stats?.totalReceivedInbox ?? 0,
        totalRescuedFromSpam: warmup?.stats?.totalRescuedFromSpam ?? 0,
        totalReplied: warmup?.stats?.totalReplied ?? 0,
        deliverabilityScore: warmup?.stats?.deliverabilityScore ?? 100,
        lastCycleAt: warmup?.stats?.lastCycleAt ?? null,
        lastScanAt: warmup?.stats?.lastScanAt ?? null,
      },
    };
  }

  private pick<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  private startOfUtcDay(d: Date): Date {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  private resolveWorkspaceId(authUser: AuthUser): Types.ObjectId {
    const workspaceId = authUser.workspaceId;
    if (!workspaceId || !Types.ObjectId.isValid(workspaceId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_CONTEXT_REQUIRED',
        'A valid workspace context is required',
      );
    }
    return new Types.ObjectId(workspaceId);
  }

  private async applyWarmupVisibility(
    filter: Record<string, unknown>,
    workspaceId: Types.ObjectId,
    authUser: AuthUser,
  ): Promise<void> {
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    appendOwnerScope(filter, access.dataAccess.warmup, authUser.sub);
  }

  private toObjectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_ID', 'Invalid ObjectId');
    }
    return new Types.ObjectId(id);
  }
}
