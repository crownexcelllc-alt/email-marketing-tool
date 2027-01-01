import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import { Contact, ContactDocument } from '../contacts/schemas/contact.schema';
import { ContactSubscriptionStatus } from '../contacts/constants/contact.enums';
import { QueueService } from '../queue/queue.service';
import { SegmentType } from '../segments/constants/segment.enums';
import { Segment, SegmentFilters } from '../segments/schemas/segment.schema';
import {
  SenderAccountStatus,
  SenderChannelType,
} from '../sender-accounts/constants/sender-account.enums';
import { SenderAccount } from '../sender-accounts/schemas/sender-account.schema';
import { TemplateChannelType } from '../templates/constants/template.enums';
import { Template } from '../templates/schemas/template.schema';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { appendOwnerScope } from '../workspaces/constants/workspace-data-access';
import { campaignScopeFilter, resolveCampaignScope } from './campaign-access';
import { CampaignDistributionService } from './campaign-distribution.service';
import { PriorityCampaignService } from './priority/priority-campaign.service';
import {
  CAMPAIGN_STOP_REASON_MANUAL,
  CAMPAIGN_STOP_REASON_PRIORITY,
  CampaignChannel,
  CampaignDistributionStrategy,
  CampaignSendingProfile,
  DAILY_LIMIT_FAILURE_PATTERN,
  CampaignStatus,
  CampaignRecipientStatus,
} from './constants/campaign.enums';
import { resolveEmailPreset } from './campaign-sending-profile.utils';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { ListCampaignAudienceDto } from './dto/list-campaign-audience.dto';
import { ListCampaignsDto } from './dto/list-campaigns.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { Campaign, CampaignDocument } from './schemas/campaign.schema';
import { CampaignRecipient } from './schemas/campaign-recipient.schema';
import { CampaignListResponse, CampaignResponse } from './types/campaign.response';
import { ContactListResponse, ContactResponse } from '../contacts/types/contact.response';
import { ContactActivity } from '../tracking/schemas/contact-activity.schema';
import { recipientEngagement, engagementTotals } from '../tracking/recipient-engagement';
import { ListCampaignRecipientDetailsDto } from './dto/list-campaign-recipient-details.dto';

@Injectable()
export class CampaignsService {
  private readonly limitResetDelayMs =
    Math.max(1, Number(process.env.CAMPAIGN_LIMIT_RESET_DELAY_MINUTES ?? 24 * 60)) * 60 * 1000;

  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<Campaign>,
    @InjectModel(CampaignRecipient.name)
    private readonly campaignRecipientModel: Model<CampaignRecipient>,
    @InjectModel(SenderAccount.name)
    private readonly senderAccountModel: Model<SenderAccount>,
    @InjectModel(Template.name)
    private readonly templateModel: Model<Template>,
    @InjectModel(Segment.name)
    private readonly segmentModel: Model<Segment>,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<Contact>,
    @InjectModel(ContactActivity.name)
    private readonly contactActivityModel: Model<ContactActivity>,
    private readonly workspacesService: WorkspacesService,
    private readonly queueService: QueueService,
    private readonly campaignDistributionService: CampaignDistributionService,
    private readonly priorityCampaignService: PriorityCampaignService,
  ) {}

  async create(dto: CreateCampaignDto, authUser: AuthUser): Promise<CampaignResponse> {
    const { workspaceId: workspaceObjectId } = await resolveCampaignScope(
      this.workspacesService,
      authUser,
    );
    const workspaceId = workspaceObjectId.toString();
    this.assertDelayRange(dto.randomDelayMinSeconds, dto.randomDelayMaxSeconds);

    const senderAccountIds = this.uniqueObjectIds(dto.senderAccountIds);
    const contactIds = this.uniqueObjectIds(dto.contactIds ?? []);
    const segmentId = dto.segmentId ? this.toObjectId(dto.segmentId, 'INVALID_SEGMENT_ID') : null;
    const templateId = this.toObjectId(dto.templateId, 'INVALID_TEMPLATE_ID');

    await this.validateSenderOwnership(workspaceId, dto.channel, senderAccountIds, false, authUser);
    await this.validateTemplateOwnership(workspaceId, dto.channel, templateId, authUser);
    await this.validateSegmentOwnership(workspaceId, segmentId);
    await this.validateContactsOwnership(workspaceId, contactIds, authUser);

    const created = await this.campaignModel.create({
      workspaceId: workspaceObjectId,
      createdBy: this.toObjectId(authUser.sub, 'INVALID_USER_ID'),
      name: dto.name.trim(),
      channel: dto.channel,
      senderAccountIds,
      segmentId,
      contactIds,
      templateId,
      status: dto.status ?? CampaignStatus.DRAFT,
      sendingProfile: dto.sendingProfile ?? CampaignSendingProfile.CUSTOM,
      sendingProfileStartedAt: null,
      timezone: dto.timezone ?? 'UTC',
      startAt: dto.startAt ? new Date(dto.startAt) : null,
      sendingWindowStart: dto.sendingWindowStart ?? null,
      sendingWindowEnd: dto.sendingWindowEnd ?? null,
      dailyCap: dto.dailyCap ?? null,
      rampEnabled: dto.rampEnabled ?? false,
      rampStartCap: dto.rampStartCap ?? 30,
      rampStepPerDay: dto.rampStepPerDay ?? 10,
      rampMaxCap: dto.rampMaxCap ?? 100,
      rampDayIndex: 0,
      mirrorToSentFolder: dto.mirrorToSentFolder ?? false,
      trackOpens: dto.trackOpens ?? true,
      trackClicks: dto.trackClicks ?? true,
      randomDelayMinSeconds: dto.randomDelayMinSeconds ?? 0,
      randomDelayMaxSeconds: dto.randomDelayMaxSeconds ?? 0,
      settings: {
        distributionStrategy:
          dto.settings?.distributionStrategy ?? CampaignDistributionStrategy.ROUND_ROBIN,
      },
      stats: {
        totalRecipients: 0,
        queuedRecipients: 0,
        skippedRecipients: 0,
        sentRecipients: 0,
        failedRecipients: 0,
        limitFailedRecipients: 0,
        openCount: 0,
        uniqueOpenCount: 0,
        clickCount: 0,
        uniqueClickCount: 0,
        whatsappSentCount: 0,
        whatsappDeliveredCount: 0,
        whatsappReadCount: 0,
        whatsappFailedCount: 0,
        lastStartedAt: null,
        lastOpenedAt: null,
        lastClickedAt: null,
        lastWhatsappStatusAt: null,
      },
    });

    await created.populate('templateId');
    return this.toResponse(created);
  }

  async findAll(query: ListCampaignsDto, authUser: AuthUser): Promise<CampaignListResponse> {
    const scope = await resolveCampaignScope(this.workspacesService, authUser);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const filter: Record<string, unknown> = campaignScopeFilter(scope);

    if (query.channel) {
      filter.channel = query.channel;
    }

    if (query.status) {
      filter.status = query.status;
    }

    if (query.search?.trim()) {
      filter.name = new RegExp(this.escapeRegex(query.search.trim()), 'i');
    }

    const [items, total] = await Promise.all([
      this.campaignModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('templateId')
        .exec(),
      this.campaignModel.countDocuments(filter).exec(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    const campaignResponses = await Promise.all(items.map((item) => this.toResponse(item)));

    return {
      items: campaignResponses,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  async emailEngagement(authUser: AuthUser) {
    const scope = await resolveCampaignScope(this.workspacesService, authUser);
    const campaignIds = await this.campaignModel
      .find({ ...campaignScopeFilter(scope), channel: CampaignChannel.EMAIL })
      .select('_id')
      .lean()
      .exec()
      .then((rows) => rows.map((row) => row._id));

    // A contact can open several campaigns. Count them once across the workspace.
    const [counts] = await this.contactActivityModel
      .aggregate<{ openers: number; clickers: number }>([
        ...recipientEngagement(
          this.campaignRecipientModel.collection.name,
          scope.workspaceId,
          campaignIds,
        ),
        {
          $group: {
            _id: '$recipient.contactId',
            opened: { $max: { $cond: ['$opens', 1, 0] } },
            clicked: { $max: { $cond: ['$clicks', 1, 0] } },
          },
        },
        { $group: { _id: null, openers: { $sum: '$opened' }, clickers: { $sum: '$clicked' } } },
      ])
      .exec();
    return { openers: counts?.openers ?? 0, clickers: counts?.clickers ?? 0 };
  }

  async findOne(id: string, authUser: AuthUser): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    return this.toResponse(campaign);
  }

  async findAudience(
    id: string,
    query: ListCampaignAudienceDto,
    authUser: AuthUser,
  ): Promise<ContactListResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;

    const audienceContactIds = await this.resolveAudienceContactIds(campaign, authUser);
    if (!audienceContactIds.length) {
      return {
        items: [],
        pagination: {
          page,
          limit,
          total: 0,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        },
      };
    }

    const sendabilityFilter =
      campaign.channel === CampaignChannel.EMAIL
        ? { email: { $nin: [null, ''] } }
        : { phone: { $nin: [null, ''] } };

    const filter: Record<string, unknown> = {
      workspaceId: campaign.workspaceId,
      _id: { $in: audienceContactIds },
      ...sendabilityFilter,
    };
    const access = await this.workspacesService.getUserDataAccess(
      campaign.workspaceId.toString(),
      authUser,
    );
    appendOwnerScope(filter, access.dataAccess.contacts, authUser.sub);

    const [items, total] = await Promise.all([
      this.contactModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.contactModel.countDocuments(filter).exec(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      items: items.map((item) => this.toContactResponse(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  async findRecipientDetails(
    campaignId: string,
    query: ListCampaignRecipientDetailsDto,
    authUser: AuthUser,
  ) {
    const campaign = await this.findOwnedCampaign(campaignId, authUser);
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const workspaceId = campaign.workspaceId;

    const senderAccounts = await this.senderAccountModel
      .find({
        workspaceId,
        _id: { $in: campaign.senderAccountIds },
      })
      .select('_id name channelType email.email whatsapp.phoneNumber')
      .lean()
      .exec();

    const engagement = await this.contactActivityModel
      .aggregate<{
        _id: Types.ObjectId;
        opens: number;
        clicks: number;
      }>(
        recipientEngagement(this.campaignRecipientModel.collection.name, workspaceId, [
          campaign._id,
        ]),
      )
      .exec();
    const openedIds = engagement.filter((row) => row.opens > 0).map((row) => row._id);
    const clickedIds = engagement.filter((row) => row.clicks > 0).map((row) => row._id);

    const [sentCount, pendingCount, failedCount] = await Promise.all([
      this.campaignRecipientModel
        .countDocuments({
          campaignId: campaign._id,
          status: CampaignRecipientStatus.SENT,
        })
        .exec(),
      this.campaignRecipientModel
        .countDocuments({
          campaignId: campaign._id,
          $or: [
            {
              status: {
                $in: [
                  CampaignRecipientStatus.PENDING,
                  CampaignRecipientStatus.QUEUED,
                  CampaignRecipientStatus.SENDING,
                ],
              },
            },
            {
              status: CampaignRecipientStatus.FAILED,
              failureReason: { $regex: DAILY_LIMIT_FAILURE_PATTERN },
            },
          ],
        })
        .exec(),
      this.campaignRecipientModel
        .countDocuments({
          campaignId: campaign._id,
          status: CampaignRecipientStatus.FAILED,
        })
        .exec(),
    ]);

    const summary = {
      sent: sentCount,
      pending: pendingCount,
      failed: failedCount,
      opened: openedIds.length,
      clicked: clickedIds.length,
      notOpened: Math.max(0, sentCount - openedIds.length),
    };

    const filterQuery: Record<string, any> = {
      campaignId: campaign._id,
    };
    const visibleContactIds = await this.getVisibleContactIds(workspaceId.toString(), authUser);

    const tab = query.filter || 'sent';

    if (tab === 'sent') {
      filterQuery.status = CampaignRecipientStatus.SENT;
    } else if (tab === 'pending') {
      filterQuery.$or = [
        {
          status: {
            $in: [
              CampaignRecipientStatus.PENDING,
              CampaignRecipientStatus.QUEUED,
              CampaignRecipientStatus.SENDING,
            ],
          },
        },
        {
          status: CampaignRecipientStatus.FAILED,
          failureReason: { $regex: DAILY_LIMIT_FAILURE_PATTERN },
        },
      ];
    } else if (tab === 'failed') {
      filterQuery.status = CampaignRecipientStatus.FAILED;
    } else if (tab === 'opened') {
      filterQuery.status = CampaignRecipientStatus.SENT;
      filterQuery._id = { $in: openedIds };
    } else if (tab === 'clicked') {
      filterQuery.status = CampaignRecipientStatus.SENT;
      filterQuery._id = { $in: clickedIds };
    } else if (tab === 'notOpened') {
      filterQuery.status = CampaignRecipientStatus.SENT;
      filterQuery._id = { $nin: openedIds };
    }

    if (query.search?.trim()) {
      const searchReg = new RegExp(this.escapeRegex(query.search.trim()), 'i');
      const contactFilter: Record<string, unknown> = {
        workspaceId,
        $or: [
          { firstName: searchReg },
          { lastName: searchReg },
          { email: searchReg },
          { phone: searchReg },
        ],
      };
      if (visibleContactIds) {
        contactFilter._id = { $in: visibleContactIds };
      }
      const contacts = await this.contactModel.find(contactFilter).select('_id').lean().exec();

      filterQuery.contactId = { $in: contacts.map((contact) => contact._id) };
    } else if (visibleContactIds) {
      filterQuery.contactId = { $in: visibleContactIds };
    }

    const [recipients, total] = await Promise.all([
      this.campaignRecipientModel
        .find(filterQuery)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('contactId')
        .exec(),
      this.campaignRecipientModel.countDocuments(filterQuery).exec(),
    ]);

    // Resolve contacts that were not populated (null contactId)
    const nullContactRecipients = recipients.filter((r) => !r.contactId);
    const resolvedContactsMap = new Map<string, any>();
    if (nullContactRecipients.length > 0) {
      const addresses = nullContactRecipients.map((r) => r.address).filter(Boolean);
      if (addresses.length > 0) {
        const contactFilter: Record<string, unknown> = {
          workspaceId,
          $or: [
            { email: { $in: addresses } },
            { emailNormalized: { $in: addresses } },
            { phone: { $in: addresses } },
            { phoneNormalized: { $in: addresses } },
          ],
        };
        if (visibleContactIds) {
          contactFilter._id = { $in: visibleContactIds };
        }
        const contacts = await this.contactModel.find(contactFilter).lean().exec();
        for (const contactObj of contacts) {
          if (contactObj.email) {
            resolvedContactsMap.set(contactObj.email.toLowerCase(), contactObj);
          }
          if (contactObj.emailNormalized) {
            resolvedContactsMap.set(contactObj.emailNormalized.toLowerCase(), contactObj);
          }
          if (contactObj.phone) {
            resolvedContactsMap.set(contactObj.phone, contactObj);
          }
          if (contactObj.phoneNormalized) {
            resolvedContactsMap.set(contactObj.phoneNormalized, contactObj);
          }
        }
      }
    }

    const resolvedItems = recipients.map((recipient) => {
      let contactObj = recipient.contactId as any;
      if (!contactObj && recipient.address) {
        contactObj = resolvedContactsMap.get(recipient.address.toLowerCase());
      }
      return {
        recipient,
        contactObj,
      };
    });

    const activities = await this.contactActivityModel
      .find({
        campaignId: campaign._id,
        campaignRecipientId: { $in: recipients.map((recipient) => recipient._id) },
      })
      .lean()
      .exec();

    const activityMap = new Map<string, Record<string, Date>>();
    for (const act of activities) {
      const id = act.campaignRecipientId.toString();
      const times = activityMap.get(id) ?? {};
      if (!times[act.eventType] || times[act.eventType] > act.occurredAt) {
        times[act.eventType] = act.occurredAt;
      }
      activityMap.set(id, times);
    }

    const items = resolvedItems.map(({ recipient, contactObj }) => {
      const cId = contactObj?._id?.toString() || '';
      const act = activityMap.get(recipient._id.toString()) || {};

      let name = '';
      if (contactObj) {
        name =
          (contactObj.fullName || '').trim() ||
          `${contactObj.firstName || ''} ${contactObj.lastName || ''}`.trim();
      }

      return {
        id: recipient._id.toString(),
        contactId: cId,
        name: name,
        email: contactObj?.email || recipient.address,
        status: recipient.status,
        sentAt: recipient.sentAt,
        openedAt: act.open || null,
        clickedAt: act.click || null,
        failureReason: recipient.failureReason || null,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      summary,
      senderAccounts: senderAccounts.map((sender) => ({
        id: sender._id.toString(),
        name: sender.name,
        channel: sender.channelType,
        address:
          sender.channelType === SenderChannelType.EMAIL
            ? (sender.email?.email ?? null)
            : (sender.whatsapp?.phoneNumber ?? null),
      })),
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  async exportRecipientsCsv(
    campaignId: string,
    type: 'sent' | 'remaining_failed',
    authUser: AuthUser,
  ): Promise<string> {
    const campaign = await this.findOwnedCampaign(campaignId, authUser);
    const workspaceId = campaign.workspaceId;

    const filterQuery: Record<string, any> = {
      campaignId: campaign._id,
    };
    const visibleContactIds = await this.getVisibleContactIds(workspaceId.toString(), authUser);

    if (type === 'sent') {
      filterQuery.status = CampaignRecipientStatus.SENT;
    } else {
      filterQuery.status = { $ne: CampaignRecipientStatus.SENT };
    }
    if (visibleContactIds) {
      filterQuery.contactId = { $in: visibleContactIds };
    }

    const recipients = await this.campaignRecipientModel
      .find(filterQuery)
      .populate('contactId')
      .exec();

    // Map contacts that are not populated (fallback)
    const nullContactRecipients = recipients.filter((r) => !r.contactId);
    const resolvedContactsMap = new Map<string, any>();
    if (nullContactRecipients.length > 0) {
      const addresses = nullContactRecipients.map((r) => r.address).filter(Boolean);
      if (addresses.length > 0) {
        const contactFilter: Record<string, unknown> = {
          workspaceId,
          $or: [
            { email: { $in: addresses } },
            { emailNormalized: { $in: addresses } },
            { phone: { $in: addresses } },
            { phoneNormalized: { $in: addresses } },
          ],
        };
        if (visibleContactIds) {
          contactFilter._id = { $in: visibleContactIds };
        }
        const contacts = await this.contactModel.find(contactFilter).lean().exec();
        for (const contactObj of contacts) {
          if (contactObj.email) resolvedContactsMap.set(contactObj.email.toLowerCase(), contactObj);
          if (contactObj.emailNormalized)
            resolvedContactsMap.set(contactObj.emailNormalized.toLowerCase(), contactObj);
          if (contactObj.phone) resolvedContactsMap.set(contactObj.phone, contactObj);
          if (contactObj.phoneNormalized)
            resolvedContactsMap.set(contactObj.phoneNormalized, contactObj);
        }
      }
    }

    const escapeCsv = (str: unknown) => {
      const s = str === null || str === undefined ? '' : String(str);
      return `"${s.replace(/"/g, '""')}"`;
    };

    let csvContent = 'Name,Email,Status,Failure Reason,Sent At\n';

    for (const recipient of recipients) {
      let contactObj = recipient.contactId as any;
      if (!contactObj && recipient.address) {
        contactObj = resolvedContactsMap.get(recipient.address.toLowerCase());
      }

      let name = '';
      if (contactObj) {
        name =
          (contactObj.fullName || '').trim() ||
          `${contactObj.firstName || ''} ${contactObj.lastName || ''}`.trim();
      }

      const email = contactObj?.email || recipient.address || '';

      let displayStatus: string = recipient.status;
      if (recipient.status === 'failed') {
        const reason = recipient.failureReason || '';
        if (DAILY_LIMIT_FAILURE_PATTERN.test(reason)) {
          displayStatus = 'remaining (limit exceeded)';
        }
      }

      const failureReason = recipient.failureReason || '';
      const sentAt = recipient.sentAt ? recipient.sentAt.toISOString() : '';

      csvContent += `${escapeCsv(name)},${escapeCsv(email)},${escapeCsv(displayStatus)},${escapeCsv(failureReason)},${escapeCsv(sentAt)}\n`;
    }

    return csvContent;
  }

  async update(id: string, dto: UpdateCampaignDto, authUser: AuthUser): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    const isManuallyPaused =
      campaign.status === CampaignStatus.PAUSED &&
      campaign.stopReason === CAMPAIGN_STOP_REASON_MANUAL;

    if (campaign.status !== CampaignStatus.DRAFT && !isManuallyPaused) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_LOCKED',
        'Only draft or manually paused campaigns can be edited. Pause a running campaign before editing it.',
      );
    }

    const workspaceId = campaign.workspaceId.toString();
    let hasEdits = false;

    if (dto.name !== undefined) {
      const nextName = dto.name.trim();
      hasEdits ||= campaign.name !== nextName;
      campaign.name = nextName;
    }

    if (dto.channel !== undefined) {
      hasEdits ||= campaign.channel !== dto.channel;
      campaign.channel = dto.channel;
    }

    if (dto.senderAccountIds !== undefined) {
      const nextSenderAccountIds = this.uniqueObjectIds(dto.senderAccountIds);
      hasEdits ||= !this.objectIdArraysEqual(campaign.senderAccountIds, nextSenderAccountIds);
      campaign.senderAccountIds = nextSenderAccountIds;
    }

    if (dto.segmentId !== undefined) {
      const nextSegmentId = dto.segmentId
        ? this.toObjectId(dto.segmentId, 'INVALID_SEGMENT_ID')
        : null;
      hasEdits ||= !this.objectIdsEqual(campaign.segmentId, nextSegmentId);
      campaign.segmentId = nextSegmentId;
    }

    if (dto.contactIds !== undefined) {
      const nextContactIds = this.uniqueObjectIds(dto.contactIds);
      hasEdits ||= !this.objectIdArraysEqual(campaign.contactIds, nextContactIds);
      campaign.contactIds = nextContactIds;
    }

    if (dto.templateId !== undefined) {
      const nextTemplateId = this.toObjectId(dto.templateId, 'INVALID_TEMPLATE_ID');
      hasEdits ||= !this.objectIdsEqual(campaign.templateId, nextTemplateId);
      campaign.templateId = nextTemplateId;
    }

    if (dto.timezone !== undefined) {
      hasEdits ||= campaign.timezone !== dto.timezone;
      campaign.timezone = dto.timezone;
    }

    if (dto.startAt !== undefined) {
      const nextStartAt = dto.startAt ? new Date(dto.startAt) : null;
      hasEdits ||= !this.datesEqual(campaign.startAt, nextStartAt);
      campaign.startAt = nextStartAt;
    }

    if (dto.sendingWindowStart !== undefined) {
      const nextSendingWindowStart = dto.sendingWindowStart ?? null;
      hasEdits ||= campaign.sendingWindowStart !== nextSendingWindowStart;
      campaign.sendingWindowStart = nextSendingWindowStart;
    }

    if (dto.sendingWindowEnd !== undefined) {
      const nextSendingWindowEnd = dto.sendingWindowEnd ?? null;
      hasEdits ||= campaign.sendingWindowEnd !== nextSendingWindowEnd;
      campaign.sendingWindowEnd = nextSendingWindowEnd;
    }

    if (dto.dailyCap !== undefined) {
      const nextDailyCap = dto.dailyCap ?? null;
      hasEdits ||= campaign.dailyCap !== nextDailyCap;
      campaign.dailyCap = nextDailyCap;
    }

    const profileChanged =
      dto.sendingProfile !== undefined &&
      (campaign.sendingProfile ?? CampaignSendingProfile.CUSTOM) !== dto.sendingProfile;
    if (profileChanged) {
      hasEdits = true;
      campaign.sendingProfile = dto.sendingProfile;
      campaign.sendingProfileStartedAt =
        dto.sendingProfile === CampaignSendingProfile.SAFE ? new Date() : null;
    }

    if (dto.rampEnabled !== undefined) {
      hasEdits ||= campaign.rampEnabled !== dto.rampEnabled;
      campaign.rampEnabled = dto.rampEnabled;
    }

    if (dto.rampStartCap !== undefined) {
      hasEdits ||= campaign.rampStartCap !== dto.rampStartCap;
      campaign.rampStartCap = dto.rampStartCap;
    }

    if (dto.rampStepPerDay !== undefined) {
      hasEdits ||= campaign.rampStepPerDay !== dto.rampStepPerDay;
      campaign.rampStepPerDay = dto.rampStepPerDay;
    }

    if (dto.rampMaxCap !== undefined) {
      hasEdits ||= campaign.rampMaxCap !== dto.rampMaxCap;
      campaign.rampMaxCap = dto.rampMaxCap;
    }

    if (dto.mirrorToSentFolder !== undefined) {
      hasEdits ||= campaign.mirrorToSentFolder !== dto.mirrorToSentFolder;
      campaign.mirrorToSentFolder = dto.mirrorToSentFolder;
    }

    if (dto.trackOpens !== undefined) {
      hasEdits ||= campaign.trackOpens !== dto.trackOpens;
      campaign.trackOpens = dto.trackOpens;
    }

    if (dto.trackClicks !== undefined) {
      hasEdits ||= campaign.trackClicks !== dto.trackClicks;
      campaign.trackClicks = dto.trackClicks;
    }

    if (dto.randomDelayMinSeconds !== undefined) {
      hasEdits ||= campaign.randomDelayMinSeconds !== dto.randomDelayMinSeconds;
      campaign.randomDelayMinSeconds = dto.randomDelayMinSeconds;
    }

    if (dto.randomDelayMaxSeconds !== undefined) {
      hasEdits ||= campaign.randomDelayMaxSeconds !== dto.randomDelayMaxSeconds;
      campaign.randomDelayMaxSeconds = dto.randomDelayMaxSeconds;
    }

    if (dto.settings?.distributionStrategy !== undefined) {
      hasEdits ||= campaign.settings.distributionStrategy !== dto.settings.distributionStrategy;
      campaign.settings.distributionStrategy = dto.settings.distributionStrategy;
    }

    if (!hasEdits) {
      return this.toResponse(campaign);
    }

    this.assertDelayRange(campaign.randomDelayMinSeconds, campaign.randomDelayMaxSeconds);

    await this.validateSenderOwnership(
      workspaceId,
      campaign.channel,
      campaign.senderAccountIds,
      false,
      authUser,
    );
    await this.validateTemplateOwnership(
      workspaceId,
      campaign.channel,
      campaign.populated('templateId') || campaign.templateId?._id || campaign.templateId,
      authUser,
    );
    await this.validateSegmentOwnership(workspaceId, campaign.segmentId);
    await this.validateContactsOwnership(workspaceId, campaign.contactIds, authUser);

    campaign.editedAt = new Date();

    const updateFilter = isManuallyPaused
      ? {
          _id: campaign._id,
          status: CampaignStatus.PAUSED,
          stopReason: CAMPAIGN_STOP_REASON_MANUAL,
        }
      : { _id: campaign._id, status: CampaignStatus.DRAFT };
    const saved = await this.campaignModel
      .findOneAndUpdate(
        updateFilter,
        {
          ...(profileChanged && { $unset: { balancedRampBySender: 1 } }),
          $set: {
            name: campaign.name,
            channel: campaign.channel,
            senderAccountIds: campaign.senderAccountIds,
            segmentId: campaign.segmentId,
            contactIds: campaign.contactIds,
            templateId:
              campaign.populated('templateId') || campaign.templateId?._id || campaign.templateId,
            timezone: campaign.timezone,
            startAt: campaign.startAt,
            sendingWindowStart: campaign.sendingWindowStart,
            sendingWindowEnd: campaign.sendingWindowEnd,
            dailyCap: campaign.dailyCap,
            sendingProfile: campaign.sendingProfile,
            sendingProfileStartedAt: campaign.sendingProfileStartedAt,
            rampEnabled: campaign.rampEnabled,
            rampStartCap: campaign.rampStartCap,
            rampStepPerDay: campaign.rampStepPerDay,
            rampMaxCap: campaign.rampMaxCap,
            trackOpens: campaign.trackOpens,
            trackClicks: campaign.trackClicks,
            randomDelayMinSeconds: campaign.randomDelayMinSeconds,
            randomDelayMaxSeconds: campaign.randomDelayMaxSeconds,
            'settings.distributionStrategy': campaign.settings?.distributionStrategy,
            editedAt: campaign.editedAt,
          },
        },
        { returnDocument: 'after' },
      )
      .populate('templateId')
      .exec();
    if (!saved) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'CAMPAIGN_EDIT_STATE_CHANGED',
        'The campaign status changed while you were editing. Refresh the campaign and try again.',
      );
    }
    return this.toResponse(saved);
  }

  async remove(id: string, authUser: AuthUser): Promise<{ deleted: true; id: string }> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    await this.campaignModel.deleteOne({ _id: campaign._id }).exec();

    return {
      deleted: true,
      id,
    };
  }

  async duplicate(id: string, authUser: AuthUser): Promise<CampaignResponse> {
    const original = await this.findOwnedCampaign(id, authUser);
    const workspaceId = original.workspaceId.toString();
    await this.validateSenderOwnership(
      workspaceId,
      original.channel,
      original.senderAccountIds,
      false,
      authUser,
    );
    await this.validateTemplateOwnership(
      workspaceId,
      original.channel,
      original.populated('templateId') || original.templateId?._id || original.templateId,
      authUser,
    );
    await this.validateContactsOwnership(workspaceId, original.contactIds, authUser);

    const cleanName = original.name.replace(/ - Copy( \d+)?$/, '').trim();
    const escapedCleanName = cleanName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const nameRegex = new RegExp(`^${escapedCleanName}( - Copy \\d+)?$`);

    const highestCopy = await this.campaignModel
      .findOne({
        workspaceId: original.workspaceId,
        createdBy: new Types.ObjectId(authUser.sub),
        name: nameRegex,
      })
      .sort({ copyNumber: -1 })
      .select('copyNumber')
      .lean()
      .exec();

    const copyNumber = ((highestCopy?.copyNumber as number) ?? 0) + 1;
    const nameSuffix = ` - Copy ${copyNumber}`;

    const duplicated = await this.campaignModel.create({
      workspaceId: original.workspaceId,
      createdBy: this.toObjectId(authUser.sub, 'INVALID_USER_ID'),
      name: `${cleanName}${nameSuffix}`,
      channel: original.channel,
      senderAccountIds: original.senderAccountIds,
      segmentId: original.segmentId,
      contactIds: original.contactIds,
      templateId:
        original.populated('templateId') || original.templateId?._id || original.templateId,
      status: CampaignStatus.DRAFT,
      sendingProfile: original.sendingProfile ?? CampaignSendingProfile.CUSTOM,
      sendingProfileStartedAt: null,
      priorityPausedCampaignIds: [],
      timezone: original.timezone ?? 'UTC',
      startAt: null,
      sendingWindowStart: original.sendingWindowStart ?? null,
      sendingWindowEnd: original.sendingWindowEnd ?? null,
      dailyCap: original.dailyCap ?? null,
      rampEnabled: original.rampEnabled ?? false,
      rampStartCap: original.rampStartCap ?? 30,
      rampStepPerDay: original.rampStepPerDay ?? 10,
      rampMaxCap: original.rampMaxCap ?? 100,
      rampDayIndex: 0,
      mirrorToSentFolder: original.mirrorToSentFolder ?? false,
      trackOpens: original.trackOpens ?? true,
      trackClicks: original.trackClicks ?? true,
      randomDelayMinSeconds: original.randomDelayMinSeconds ?? 0,
      randomDelayMaxSeconds: original.randomDelayMaxSeconds ?? 0,
      settings: {
        distributionStrategy:
          original.settings?.distributionStrategy ?? CampaignDistributionStrategy.ROUND_ROBIN,
      },
      stats: {
        totalRecipients: 0,
        queuedRecipients: 0,
        skippedRecipients: 0,
        sentRecipients: 0,
        failedRecipients: 0,
        limitFailedRecipients: 0,
        openCount: 0,
        uniqueOpenCount: 0,
        clickCount: 0,
        uniqueClickCount: 0,
        whatsappSentCount: 0,
        whatsappDeliveredCount: 0,
        whatsappReadCount: 0,
        whatsappFailedCount: 0,
        lastStartedAt: null,
        lastOpenedAt: null,
        lastClickedAt: null,
        lastWhatsappStatusAt: null,
      },
      trackingBaseUrl: null,
      editedAt: null,
      copyNumber,
    });

    await duplicated.populate('templateId');
    return this.toResponse(duplicated);
  }

  async start(id: string, authUser: AuthUser, trackingBaseUrl: string): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    const workspaceId = campaign.workspaceId.toString();

    await this.validateTemplateOwnership(
      workspaceId,
      campaign.channel,
      campaign.populated('templateId') || campaign.templateId?._id || campaign.templateId,
      authUser,
    );
    await this.validateSegmentOwnership(workspaceId, campaign.segmentId);
    await this.validateContactsOwnership(workspaceId, campaign.contactIds, authUser);

    const recipients = await this.resolveAudienceRecipients(campaign, authUser);
    const eligibleSenders = await this.validateSenderOwnership(
      workspaceId,
      campaign.channel,
      campaign.senderAccountIds,
      true,
      authUser,
    );

    // Seed the daily ramp so day one sends exactly rampStartCap, then +step/day.
    const isBalanced = campaign.sendingProfile === CampaignSendingProfile.BALANCED;
    const keepProgress =
      isBalanced && campaign.status === CampaignStatus.PAUSED && campaign.sendingProfileStartedAt;
    if (
      campaign.channel === CampaignChannel.EMAIL &&
      !keepProgress &&
      (isBalanced || campaign.sendingProfile === CampaignSendingProfile.SAFE)
    ) {
      campaign.sendingProfileStartedAt =
        campaign.startAt && campaign.startAt.getTime() > Date.now() ? campaign.startAt : new Date();
    }
    const preset = resolveEmailPreset(campaign);
    if (campaign.rampEnabled && !preset) {
      campaign.dailyCap = campaign.rampStartCap;
      campaign.rampDayIndex = 0;
    }

    const senderCaps = eligibleSenders.map((sender) => ({
      senderAccountId: sender._id.toString(),
      dailyLimit: this.resolveSenderDailyLimit(sender, preset?.dailyLimit ?? campaign.dailyCap),
      hourlyLimit: this.resolveSenderHourlyLimit(sender, preset?.hourlyLimit ?? campaign.dailyCap),
    }));

    this.campaignDistributionService.validateCampaignCanStart(
      campaign.status,
      recipients.length,
      senderCaps,
    );

    campaign.status = campaign.startAt ? CampaignStatus.SCHEDULED : CampaignStatus.RUNNING;
    campaign.stats.totalRecipients = recipients.length;
    campaign.stats.queuedRecipients = 0;
    campaign.stats.skippedRecipients = 0;
    campaign.stats.lastStartedAt = new Date();
    campaign.trackingBaseUrl = trackingBaseUrl;
    campaign.startedAt = new Date();
    campaign.stoppedAt = null;
    campaign.stopReason = null;
    campaign.limitFailedAt = null;
    campaign.limitResumeAt = null;
    campaign.completedAt = null;

    await this.campaignModel
      .updateOne(
        { _id: campaign._id },
        {
          ...(isBalanced && !keepProgress && { $unset: { balancedRampBySender: 1 } }),
          $set: {
            status: campaign.status,
            'stats.totalRecipients': campaign.stats.totalRecipients,
            'stats.queuedRecipients': campaign.stats.queuedRecipients,
            'stats.skippedRecipients': campaign.stats.skippedRecipients,
            'stats.lastStartedAt': campaign.stats.lastStartedAt,
            dailyCap: campaign.dailyCap,
            rampDayIndex: campaign.rampDayIndex,
            sendingProfileStartedAt: campaign.sendingProfileStartedAt,
            trackingBaseUrl: campaign.trackingBaseUrl,
            startedAt: campaign.startedAt,
            stoppedAt: null,
            stopReason: null,
            limitFailedAt: null,
            limitResumeAt: null,
            completedAt: null,
          },
        },
      )
      .exec();

    const delayMs = campaign.startAt
      ? Math.max(0, campaign.startAt.getTime() - Date.now())
      : undefined;

    if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
      await this.priorityCampaignService.pauseOtherCampaigns(campaign._id);
    }

    await this.queueService.enqueueCampaignScheduler(
      {
        campaignId: campaign.id,
        workspaceId,
      },
      delayMs ? { delay: delayMs } : undefined,
    );

    return this.toResponse(campaign);
  }

  async pause(id: string, authUser: AuthUser): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    if (
      campaign.status !== CampaignStatus.RUNNING &&
      campaign.status !== CampaignStatus.SCHEDULED
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_PAUSE_NOT_ALLOWED',
        'Only running or scheduled campaigns can be paused',
      );
    }

    const result = await this.campaignModel
      .updateOne(
        { _id: campaign._id, status: { $ne: CampaignStatus.COMPLETED } },
        {
          $set: {
            status: CampaignStatus.PAUSED,
            stoppedAt: new Date(),
            stopReason: CAMPAIGN_STOP_REASON_MANUAL,
          },
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_PAUSE_NOT_ALLOWED',
        'Campaign is already completed',
      );
    }

    campaign.status = CampaignStatus.PAUSED;
    campaign.stoppedAt = new Date();
    campaign.stopReason = CAMPAIGN_STOP_REASON_MANUAL;
    return this.toResponse(campaign);
  }

  async resume(id: string, authUser: AuthUser, trackingBaseUrl: string): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);
    if (campaign.status !== CampaignStatus.PAUSED && campaign.status !== CampaignStatus.CANCELLED) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_RESUME_NOT_ALLOWED',
        'Only paused or cancelled campaigns can be resumed or restarted',
      );
    }

    const isLimitPaused =
      campaign.status === CampaignStatus.PAUSED &&
      [
        'daily sending limit reached',
        'hourly sending limit reached',
        'system limit reached',
        'circuit breaker triggered',
      ].includes(campaign.stopReason ?? '');

    if (isLimitPaused) {
      const resumeAt =
        campaign.limitResumeAt ??
        new Date((campaign.limitFailedAt ?? new Date()).getTime() + this.limitResetDelayMs);

      if (resumeAt.getTime() > Date.now()) {
        if (!campaign.limitResumeAt) {
          await this.campaignModel
            .updateOne(
              { _id: campaign._id, status: CampaignStatus.PAUSED },
              { $set: { limitResumeAt: resumeAt } },
            )
            .exec();
          campaign.limitResumeAt = resumeAt;
        }

        await this.queueService.enqueueCampaignScheduler(
          {
            campaignId: campaign.id,
            workspaceId: campaign.workspaceId.toString(),
          },
          {
            delay: Math.max(0, resumeAt.getTime() - Date.now()),
            jobId: `campaign-limit-resume-${campaign.id}-${resumeAt.getTime()}`,
          },
        );

        return this.toResponse(campaign);
      }
    }

    if (
      campaign.sendingProfile === CampaignSendingProfile.PRIORITY &&
      campaign.stopReason === CAMPAIGN_STOP_REASON_PRIORITY
    ) {
      // Resuming a priority campaign another priority campaign paused:
      // it keeps its preemption list; nothing to pause here.
    } else if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
      // Manually paused priority campaign resuming: pause everyone else again.
      await this.priorityCampaignService.pauseOtherCampaigns(campaign._id);
    }

    const wasCancelled = campaign.status === CampaignStatus.CANCELLED;
    if (wasCancelled) {
      // Clear past recipient send lists so scheduler can rebuild audience assignments
      await this.campaignRecipientModel.deleteMany({ campaignId: campaign._id }).exec();

      // Reset statistics for a fresh restart
      campaign.stats = {
        totalRecipients: 0,
        queuedRecipients: 0,
        skippedRecipients: 0,
        sentRecipients: 0,
        failedRecipients: 0,
        limitFailedRecipients: 0,
        openCount: 0,
        uniqueOpenCount: 0,
        clickCount: 0,
        uniqueClickCount: 0,
        whatsappSentCount: 0,
        whatsappDeliveredCount: 0,
        whatsappReadCount: 0,
        whatsappFailedCount: 0,
        lastStartedAt: new Date(),
        lastOpenedAt: null,
        lastClickedAt: null,
        lastWhatsappStatusAt: null,
      };
    } else {
      await this.campaignRecipientModel
        .updateMany(
          {
            campaignId: campaign._id,
            status: { $in: [CampaignRecipientStatus.QUEUED, CampaignRecipientStatus.SENDING] },
          },
          {
            $set: { status: CampaignRecipientStatus.PENDING },
          },
        )
        .exec();
    }

    campaign.status = CampaignStatus.RUNNING;
    campaign.trackingBaseUrl = trackingBaseUrl;
    campaign.stoppedAt = null;
    campaign.stopReason = null;
    campaign.limitFailedAt = null;
    campaign.limitResumeAt = null;
    if (!campaign.stats) {
      campaign.stats = {} as any;
    }
    campaign.stats.limitFailedRecipients = 0;
    if (!campaign.startedAt) {
      campaign.startedAt = new Date();
    }

    const updateFields: Record<string, any> = {
      status: CampaignStatus.RUNNING,
      trackingBaseUrl: trackingBaseUrl,
      stoppedAt: null,
      stopReason: null,
      limitFailedAt: null,
      limitResumeAt: null,
      'stats.limitFailedRecipients': 0,
    };
    if (!campaign.startedAt || wasCancelled) {
      updateFields.startedAt = new Date();
      campaign.startedAt = updateFields.startedAt;
    }
    if (
      campaign.sendingProfile === CampaignSendingProfile.BALANCED &&
      (wasCancelled || !campaign.sendingProfileStartedAt)
    ) {
      updateFields.sendingProfileStartedAt = new Date();
      updateFields.balancedRampBySender = {};
    }
    if (wasCancelled) {
      delete updateFields['stats.limitFailedRecipients'];
      updateFields.stats = campaign.stats;
      updateFields.completedAt = null;
      updateFields.limitFailedAt = null;
      updateFields.limitResumeAt = null;
      campaign.completedAt = null;
      campaign.limitFailedAt = null;
      campaign.limitResumeAt = null;
    }

    await this.campaignModel.updateOne({ _id: campaign._id }, { $set: updateFields }).exec();

    await this.queueService.enqueueCampaignScheduler({
      campaignId: campaign.id,
      workspaceId: campaign.workspaceId.toString(),
    });

    return this.toResponse(campaign);
  }

  async cancel(id: string, authUser: AuthUser): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);

    if (
      campaign.status === CampaignStatus.COMPLETED ||
      campaign.status === CampaignStatus.CANCELLED
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_CANCEL_NOT_ALLOWED',
        'Campaign is already completed or cancelled',
      );
    }

    const result = await this.campaignModel
      .updateOne(
        { _id: campaign._id, status: { $ne: CampaignStatus.COMPLETED } },
        {
          $set: {
            status: CampaignStatus.CANCELLED,
            stoppedAt: new Date(),
            stopReason: CAMPAIGN_STOP_REASON_MANUAL,
          },
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_CANCEL_NOT_ALLOWED',
        'Campaign is already completed',
      );
    }

    campaign.status = CampaignStatus.CANCELLED;
    campaign.stoppedAt = new Date();
    campaign.stopReason = CAMPAIGN_STOP_REASON_MANUAL;
    if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
      await this.priorityCampaignService.resumePriorityCampaign(campaign._id);
    }
    return this.toResponse(campaign);
  }

  async resendRemaining(id: string, authUser: AuthUser): Promise<CampaignResponse> {
    const campaign = await this.findOwnedCampaign(id, authUser);

    const legacyLimitFailedCount = await this.campaignRecipientModel
      .countDocuments({
        campaignId: campaign._id,
        status: CampaignRecipientStatus.FAILED,
        failureReason: { $regex: DAILY_LIMIT_FAILURE_PATTERN },
      })
      .exec();

    if (legacyLimitFailedCount > 0) {
      await this.campaignRecipientModel
        .updateMany(
          {
            campaignId: campaign._id,
            status: CampaignRecipientStatus.FAILED,
            failureReason: { $regex: DAILY_LIMIT_FAILURE_PATTERN },
          },
          {
            $set: {
              status: CampaignRecipientStatus.PENDING,
              failedAt: null,
            },
          },
        )
        .exec();
    }

    const pendingCount = await this.campaignRecipientModel
      .countDocuments({
        campaignId: campaign._id,
        status: {
          $in: [
            CampaignRecipientStatus.PENDING,
            CampaignRecipientStatus.QUEUED,
            CampaignRecipientStatus.SENDING,
          ],
        },
      })
      .exec();

    if (pendingCount === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'NO_LIMIT_FAILED_RECIPIENTS',
        'No pending recipients remain to resend.',
      );
    }

    const updatedStats = { ...campaign.stats };
    updatedStats.failedRecipients = Math.max(
      0,
      (updatedStats.failedRecipients || 0) - legacyLimitFailedCount,
    );
    updatedStats.queuedRecipients = pendingCount;
    updatedStats.limitFailedRecipients = 0;

    const now = new Date();
    await this.campaignModel
      .updateOne(
        { _id: campaign._id },
        {
          $set: {
            status: CampaignStatus.RUNNING,
            stats: updatedStats,
            // A resend is a new run: clear the previous run's timeline
            // (startedAt = this resend, limitFailedAt = old limit pause,
            // completedAt = old completion) so History Details does not show
            // the old limit/complete times for the new run.
            startedAt: now,
            stoppedAt: null,
            stopReason: null,
            limitFailedAt: null,
            limitResumeAt: null,
            resentAt: now,
            completedAt: null,
          },
        },
      )
      .exec();

    await this.queueService.enqueueCampaignScheduler({
      campaignId: campaign.id,
      workspaceId: campaign.workspaceId.toString(),
    });

    campaign.status = CampaignStatus.RUNNING;
    campaign.stats = updatedStats as any;
    campaign.startedAt = now;
    campaign.stoppedAt = null;
    campaign.stopReason = null;
    campaign.limitFailedAt = null;
    campaign.limitResumeAt = null;
    (campaign as any).resentAt = now;
    campaign.completedAt = null;

    return this.toResponse(campaign);
  }

  private async resolveAudienceRecipients(
    campaign: CampaignDocument,
    authUser: AuthUser,
  ): Promise<Array<{ contactId: string; address: string }>> {
    const audienceContactIds = await this.resolveAudienceContactIds(campaign, authUser);
    if (!audienceContactIds.length) {
      return [];
    }
    const contactFilter: Record<string, unknown> = {
      workspaceId: campaign.workspaceId,
      _id: { $in: audienceContactIds },
      subscriptionStatus: { $ne: ContactSubscriptionStatus.UNSUBSCRIBED },
    };
    const access = await this.workspacesService.getUserDataAccess(
      campaign.workspaceId.toString(),
      authUser,
    );
    appendOwnerScope(contactFilter, access.dataAccess.contacts, authUser.sub);
    const contacts = await this.contactModel
      .find(contactFilter)
      .select('_id email phone')
      .lean()
      .exec();

    const recipients: Array<{ contactId: string; address: string }> = [];

    for (const contact of contacts) {
      const address =
        campaign.channel === CampaignChannel.EMAIL
          ? (contact.email ?? '').trim().toLowerCase()
          : this.normalizePhone(contact.phone ?? '');

      if (!address) {
        continue;
      }

      recipients.push({
        contactId: String(contact._id),
        address,
      });
    }

    return recipients;
  }

  private async resolveAudienceContactIds(
    campaign: CampaignDocument,
    authUser: AuthUser,
  ): Promise<Types.ObjectId[]> {
    const contactIdSet = new Set<string>(campaign.contactIds.map((id) => id.toString()));

    if (campaign.segmentId) {
      const segment = await this.segmentModel
        .findOne({
          _id: campaign.segmentId,
          workspaceId: campaign.workspaceId,
        })
        .lean()
        .exec();

      if (!segment) {
        throw new AppException(HttpStatus.NOT_FOUND, 'SEGMENT_NOT_FOUND', 'Segment not found');
      }

      if (segment.type === SegmentType.STATIC) {
        for (const segmentContactId of segment.contactIds ?? []) {
          contactIdSet.add(String(segmentContactId));
        }
      } else {
        const dynamicContactIds = await this.findDynamicSegmentContactIds(
          campaign.workspaceId,
          segment.filters as SegmentFilters,
          authUser,
        );
        for (const dynamicId of dynamicContactIds) {
          contactIdSet.add(dynamicId);
        }
      }
    }

    return Array.from(contactIdSet).map((id) => this.toObjectId(id, 'INVALID_CONTACT_ID'));
  }

  private async findDynamicSegmentContactIds(
    workspaceId: Types.ObjectId,
    filters: SegmentFilters | undefined,
    authUser: AuthUser,
  ): Promise<string[]> {
    const query: Record<string, unknown> = { workspaceId };
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    appendOwnerScope(query, access.dataAccess.contacts, authUser.sub);

    const normalizedTags = (filters?.tags ?? [])
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean);
    if (normalizedTags.length) {
      query.tags = { $all: normalizedTags };
    }

    if (filters?.subscriptionStatus) {
      query.subscriptionStatus = filters.subscriptionStatus;
    }
    if (filters?.emailStatus) {
      query.emailStatus = filters.emailStatus;
    }
    if (filters?.whatsappStatus) {
      query.whatsappStatus = filters.whatsappStatus;
    }

    const contacts = await this.contactModel.find(query).select('_id').lean().exec();
    return contacts.map((contact) => String(contact._id));
  }

  private async getVisibleContactIds(
    workspaceId: string,
    authUser: AuthUser,
  ): Promise<Types.ObjectId[] | null> {
    const access = await this.workspacesService.getUserDataAccess(workspaceId, authUser);
    if (access.dataAccess.contacts === 'all') {
      return null;
    }

    const filter: Record<string, unknown> = {
      workspaceId: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
    };
    appendOwnerScope(filter, access.dataAccess.contacts, authUser.sub);
    const contacts = await this.contactModel.find(filter).select('_id').lean().exec();
    return contacts.map((contact) => contact._id as Types.ObjectId);
  }

  private async findOwnedCampaign(id: string, authUser: AuthUser): Promise<CampaignDocument> {
    const scope = await resolveCampaignScope(this.workspacesService, authUser);
    const campaign = await this.campaignModel
      .findOne({
        ...campaignScopeFilter(scope),
        _id: this.toObjectId(id, 'INVALID_CAMPAIGN_ID'),
      })
      .populate('templateId')
      .exec();

    if (!campaign) {
      throw new AppException(HttpStatus.NOT_FOUND, 'CAMPAIGN_NOT_FOUND', 'Campaign not found');
    }

    return campaign;
  }

  private async validateSenderOwnership(
    workspaceId: string,
    channel: CampaignChannel,
    senderIds: Types.ObjectId[],
    activeOnly: boolean,
    authUser: AuthUser,
  ): Promise<
    Array<{
      _id: Types.ObjectId;
      status: SenderAccountStatus;
      email?: { dailyLimit: number; hourlyLimit: number } | null;
    }>
  > {
    if (!senderIds.length) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'SENDER_ACCOUNTS_REQUIRED',
        'At least one sender account is required',
      );
    }

    const channelType =
      channel === CampaignChannel.EMAIL ? SenderChannelType.EMAIL : SenderChannelType.WHATSAPP;

    const senderFilter: Record<string, unknown> = {
      workspaceId: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
      _id: { $in: senderIds },
      channelType,
    };
    const access = await this.workspacesService.getUserDataAccess(workspaceId, authUser);
    appendOwnerScope(senderFilter, access.dataAccess.senderAccounts, authUser.sub);
    const senders = await this.senderAccountModel
      .find(senderFilter)
      .select('_id status email')
      .lean()
      .exec();

    const found = new Set(senders.map((sender) => String(sender._id)));
    const missing = senderIds.map((id) => String(id)).filter((id) => !found.has(id));

    if (missing.length) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'SENDER_ACCOUNTS_NOT_IN_WORKSPACE_OR_CHANNEL',
        'Some senderAccountIds are invalid for workspace/channel',
        { missing },
      );
    }

    const eligible = senders.filter((sender) => {
      if (!activeOnly) {
        return true;
      }

      return sender.status === SenderAccountStatus.ACTIVE;
    });

    if (activeOnly && !eligible.length) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'NO_ACTIVE_SENDERS',
        'No active sender accounts available for this campaign',
      );
    }

    return eligible.map((sender) => ({
      _id: sender._id as Types.ObjectId,
      status: sender.status as SenderAccountStatus,
      email: sender.email as { dailyLimit: number; hourlyLimit: number } | null,
    }));
  }

  private async validateTemplateOwnership(
    workspaceId: string,
    channel: CampaignChannel,
    templateId: Types.ObjectId,
    authUser: AuthUser,
  ): Promise<void> {
    const channelType =
      channel === CampaignChannel.EMAIL ? TemplateChannelType.EMAIL : TemplateChannelType.WHATSAPP;
    const templateFilter: Record<string, unknown> = {
      _id: templateId,
      workspaceId: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
      channelType,
    };
    const access = await this.workspacesService.getUserDataAccess(workspaceId, authUser);
    appendOwnerScope(templateFilter, access.dataAccess.templates, authUser.sub);
    const template = await this.templateModel.findOne(templateFilter).select('_id').lean().exec();

    if (!template) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'TEMPLATE_NOT_IN_WORKSPACE_OR_CHANNEL',
        'Template does not belong to workspace or campaign channel',
      );
    }
  }

  private async validateSegmentOwnership(
    workspaceId: string,
    segmentId: Types.ObjectId | null,
  ): Promise<void> {
    if (!segmentId) {
      return;
    }

    const segment = await this.segmentModel
      .findOne({
        _id: segmentId,
        workspaceId: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
      })
      .select('_id')
      .lean()
      .exec();

    if (!segment) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'SEGMENT_NOT_IN_WORKSPACE',
        'Segment does not belong to workspace',
      );
    }
  }

  private async validateContactsOwnership(
    workspaceId: string,
    contactIds: Types.ObjectId[],
    authUser: AuthUser,
  ): Promise<void> {
    if (!contactIds.length) {
      return;
    }

    const contactFilter: Record<string, unknown> = {
      workspaceId: this.toObjectId(workspaceId, 'INVALID_WORKSPACE_ID'),
      _id: { $in: contactIds },
    };
    const access = await this.workspacesService.getUserDataAccess(workspaceId, authUser);
    appendOwnerScope(contactFilter, access.dataAccess.contacts, authUser.sub);
    const contacts = await this.contactModel.find(contactFilter).select('_id').lean().exec();

    const found = new Set(contacts.map((contact) => String(contact._id)));
    const missing = contactIds.map((id) => String(id)).filter((id) => !found.has(id));

    if (missing.length) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CONTACTS_NOT_IN_WORKSPACE',
        'Some contactIds do not belong to workspace',
        { missing },
      );
    }
  }

  private resolveSenderDailyLimit(
    sender: { email?: { dailyLimit: number } | null },
    campaignDailyCap: number | null,
  ): number {
    const base = sender.email?.dailyLimit ?? Number.MAX_SAFE_INTEGER;
    if (!campaignDailyCap) {
      return base;
    }

    return Math.min(base, campaignDailyCap);
  }

  private resolveSenderHourlyLimit(
    sender: { email?: { hourlyLimit: number } | null },
    campaignDailyCap: number | null,
  ): number {
    const base = sender.email?.hourlyLimit ?? Number.MAX_SAFE_INTEGER;
    if (!campaignDailyCap) {
      return base;
    }

    return Math.min(base, campaignDailyCap);
  }

  private async toResponse(campaign: CampaignDocument): Promise<CampaignResponse> {
    const templateObj = campaign.templateId as any;
    const isPopulated = templateObj && typeof templateObj === 'object' && 'name' in templateObj;
    const rawTemplateId = campaign.populated('templateId') || campaign.templateId;
    const templateIdStr = rawTemplateId ? rawTemplateId.toString() : '';
    const templateName = isPopulated ? templateObj.name : null;
    const templateSubject = isPopulated
      ? templateObj.email?.subject || templateObj.whatsapp?.templateName || null
      : null;

    // Dynamically query actual counts from logs
    const [
      sentRecipients,
      failedRecipients,
      skippedRecipients,
      pendingRecipients,
      limitFailedRecipients,
      [engagement],
    ] = await Promise.all([
      this.campaignRecipientModel.countDocuments({
        campaignId: campaign._id,
        status: CampaignRecipientStatus.SENT,
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId: campaign._id,
        status: CampaignRecipientStatus.FAILED,
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId: campaign._id,
        status: CampaignRecipientStatus.SKIPPED,
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId: campaign._id,
        status: {
          $in: [
            CampaignRecipientStatus.PENDING,
            CampaignRecipientStatus.QUEUED,
            CampaignRecipientStatus.SENDING,
          ],
        },
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId: campaign._id,
        status: CampaignRecipientStatus.FAILED,
        failureReason: { $regex: DAILY_LIMIT_FAILURE_PATTERN },
      }),
      this.contactActivityModel
        .aggregate(
          engagementTotals(
            this.campaignRecipientModel.collection.name,
            campaign.workspaceId,
            campaign._id,
          ),
        )
        .exec(),
    ]);

    const totalRecipients = campaign.stats?.totalRecipients || campaign.contactIds.length || 0;
    // Remaining means recipients that are still waiting to be processed. A
    // permanently failed recipient is completed work and belongs in Failed,
    // so it must not inflate the remaining count.
    const computedRemaining = pendingRecipients;

    return {
      id: campaign.id,
      workspaceId: campaign.workspaceId.toString(),
      name: campaign.name,
      channel: campaign.channel,
      senderAccountIds: campaign.senderAccountIds.map((id) => id.toString()),
      segmentId: campaign.segmentId ? campaign.segmentId.toString() : null,
      contactIds: campaign.contactIds.map((id) => id.toString()),
      templateId: templateIdStr,
      templateName,
      templateSubject,
      status: campaign.status,
      sendingProfile: campaign.sendingProfile ?? CampaignSendingProfile.CUSTOM,
      priorityPausedCampaignIds: (campaign.priorityPausedCampaignIds ?? []).map((id) => id.toString()),
      timezone: campaign.timezone,
      startAt: campaign.startAt,
      sendingWindowStart: campaign.sendingWindowStart,
      sendingWindowEnd: campaign.sendingWindowEnd,
      dailyCap: campaign.dailyCap,
      rampEnabled: campaign.rampEnabled ?? false,
      rampStartCap: campaign.rampStartCap ?? 30,
      rampStepPerDay: campaign.rampStepPerDay ?? 10,
      rampMaxCap: campaign.rampMaxCap ?? 100,
      rampDayIndex: campaign.rampDayIndex ?? 0,
      mirrorToSentFolder: campaign.mirrorToSentFolder ?? false,
      trackOpens: campaign.trackOpens,
      trackClicks: campaign.trackClicks,
      randomDelayMinSeconds: campaign.randomDelayMinSeconds,
      randomDelayMaxSeconds: campaign.randomDelayMaxSeconds,
      settings: {
        distributionStrategy:
          campaign.settings?.distributionStrategy ?? CampaignDistributionStrategy.ROUND_ROBIN,
      },
      trackingBaseUrl: campaign.trackingBaseUrl ?? null,
      stats: {
        totalRecipients,
        queuedRecipients: computedRemaining,
        skippedRecipients,
        sentRecipients,
        failedRecipients,
        limitFailedRecipients,
        openCount: engagement?.openCount ?? 0,
        uniqueOpenCount: engagement?.uniqueOpenCount ?? 0,
        clickCount: engagement?.clickCount ?? 0,
        uniqueClickCount: engagement?.uniqueClickCount ?? 0,
        whatsappSentCount: campaign.stats?.whatsappSentCount ?? 0,
        whatsappDeliveredCount: campaign.stats?.whatsappDeliveredCount ?? 0,
        whatsappReadCount: campaign.stats?.whatsappReadCount ?? 0,
        whatsappFailedCount: campaign.stats?.whatsappFailedCount ?? 0,
        lastStartedAt: campaign.stats?.lastStartedAt ?? null,
        lastOpenedAt: campaign.stats?.lastOpenedAt ?? null,
        lastClickedAt: campaign.stats?.lastClickedAt ?? null,
        lastWhatsappStatusAt: campaign.stats?.lastWhatsappStatusAt ?? null,
      },
      editedAt: campaign.editedAt ?? null,
      copyNumber: campaign.copyNumber ?? 0,
      startedAt: campaign.startedAt ?? null,
      stoppedAt: campaign.stoppedAt ?? null,
      stopReason: campaign.stopReason ?? null,
      limitFailedAt: campaign.limitFailedAt ?? null,
      limitResumeAt: campaign.limitResumeAt ?? null,
      resentAt: (campaign as any).resentAt ?? null,
      completedAt: campaign.completedAt ?? null,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
    };
  }

  private toContactResponse(contact: ContactDocument): ContactResponse {
    const labels = contact.labels?.length ? [...contact.labels] : [...contact.tags];
    const category = contact.category || labels[0] || '';

    return {
      id: contact.id,
      workspaceId: contact.workspaceId.toString(),
      firstName: contact.firstName,
      lastName: contact.lastName,
      fullName: contact.fullName,
      email: contact.email,
      phone: contact.phone,
      company: contact.company,
      category,
      labels,
      customFields: { ...(contact.customFields ?? {}) },
      emailStatus: contact.emailStatus,
      whatsappStatus: contact.whatsappStatus,
      subscriptionStatus: contact.subscriptionStatus,
      source: contact.source,
      notes: contact.notes,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  private assertDelayRange(minDelaySeconds?: number, maxDelaySeconds?: number): void {
    if (
      minDelaySeconds !== undefined &&
      maxDelaySeconds !== undefined &&
      maxDelaySeconds < minDelaySeconds
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_DELAY_RANGE',
        'randomDelayMaxSeconds must be greater than or equal to randomDelayMinSeconds',
      );
    }
  }

  private uniqueObjectIds(ids: string[]): Types.ObjectId[] {
    return Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean))).map((id) =>
      this.toObjectId(id, 'INVALID_ID'),
    );
  }

  private objectIdsEqual(left: any, right: any): boolean {
    const leftId = left?._id ? left._id.toString() : (left?.toString() ?? null);
    const rightId = right?._id ? right._id.toString() : (right?.toString() ?? null);
    return leftId === rightId;
  }

  private objectIdArraysEqual(left: Types.ObjectId[], right: Types.ObjectId[]): boolean {
    if (left.length !== right.length) {
      return false;
    }

    const leftIds = left.map((id) => id.toString()).sort();
    const rightIds = right.map((id) => id.toString()).sort();

    return leftIds.every((id, index) => id === rightIds[index]);
  }

  private datesEqual(left: Date | null | undefined, right: Date | null | undefined): boolean {
    return (left?.getTime() ?? null) === (right?.getTime() ?? null);
  }

  private toObjectId(id: string, code: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, code, 'Invalid ObjectId');
    }

    return new Types.ObjectId(id);
  }

  private escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private normalizePhone(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }

    let normalized = trimmed.replace(/[^\d+]/g, '');
    if (normalized.startsWith('+')) {
      normalized = `+${normalized.slice(1).replace(/\+/g, '')}`;
    } else {
      normalized = normalized.replace(/\+/g, '');
    }

    return normalized;
  }
}
