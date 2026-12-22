import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import {
  resolveEmailPreset,
  resolvePresetPacing,
} from '../src/modules/campaigns/campaign-sending-profile.utils';
import {
  CampaignChannel,
  CampaignSendingProfile,
} from '../src/modules/campaigns/constants/campaign.enums';
import { EmailService } from '../src/modules/email/email.service';

const start = new Date('2026-01-01T13:30:00Z');
const day = 86_400_000;
const at = (days: number) => new Date(start.getTime() + days * day);
const balanced = {
  channel: CampaignChannel.EMAIL,
  sendingProfile: CampaignSendingProfile.BALANCED,
  sendingProfileStartedAt: start,
  startedAt: at(-10),
};

test('Balanced starts at the scheduled time, steps every 24h, and caps at 200 per sender', () => {
  const limit = (now: Date) => resolveEmailPreset(balanced, now)?.dailyLimit;
  assert.equal(limit(at(-1)), 50);
  assert.equal(limit(new Date(at(1).getTime() - 1)), 50);
  assert.deepEqual(
    Array.from({ length: 10 }, (_, index) => limit(at(index))),
    [50, 70, 90, 110, 130, 150, 170, 190, 200, 200],
  );
  const profile = resolveEmailPreset({ ...balanced, dailyCap: 10 }, at(1))!;
  assert.equal(profile.dailyLimit, 70);
  assert.equal(profile.hourlyLimit, 25);
  assert.deepEqual(resolvePresetPacing(profile, 50, 80), {
    minDelaySeconds: 120,
    maxDelaySeconds: 180,
  });
  assert.deepEqual(resolvePresetPacing(profile, 210, 250), {
    minDelaySeconds: 210,
    maxDelaySeconds: 250,
  });
});

test('Safe retains its existing growth and pacing, while Custom and WhatsApp bypass presets', () => {
  const safe = { ...balanced, sendingProfile: CampaignSendingProfile.SAFE };
  const profile = resolveEmailPreset(safe, start)!;
  assert.equal(profile.dailyLimit, 20);
  assert.equal(profile.hourlyLimit, 50);
  assert.equal(resolveEmailPreset(safe, at(1))?.dailyLimit, 22);
  assert.equal(resolveEmailPreset(safe, at(100))?.dailyLimit, 100);
  assert.deepEqual(resolvePresetPacing(profile, 15, 30), {
    minDelaySeconds: 50,
    maxDelaySeconds: 80,
  });
  assert.equal(resolveEmailPreset({ ...balanced, channel: CampaignChannel.WHATSAPP }), null);
  assert.equal(
    resolveEmailPreset({ ...balanced, sendingProfile: CampaignSendingProfile.CUSTOM }),
    null,
  );
  assert.equal(resolveEmailPreset({ channel: CampaignChannel.EMAIL }), null);
});

type Context = Parameters<EmailService['checkLimitsAndPauseIfNeeded']>[0];

function workerFixture() {
  const workspaceId = new Types.ObjectId();
  const progress = new Map<string, { dayIndex: number; increases: number }>();
  const context = {
    workspaceId,
    campaign: { ...balanced, _id: new Types.ObjectId(), balancedRampBySender: progress },
    senderAccount: { _id: new Types.ObjectId(), email: { dailyLimit: 275, hourlyLimit: 50 } },
  } as unknown as Context;
  const history = { sent: true, bounce: false, complaint: false, hourly: 0, daily: 0 };
  const settings = { dailyLimit: 275, hourlyLimit: 50 };
  const query = <T>(value: T) => ({ exec: async () => value });
  const service: EmailService = Object.assign(Object.create(EmailService.prototype), {
    workspaceSettingsModel: { findOne: () => ({ lean: () => query({ sendingLimits: settings }) }) },
    sendEventModel: {
      exists: (filter: Record<string, unknown>) => {
        assert.equal(filter.workspaceId, workspaceId);
        assert.equal(filter.senderAccountId, context.senderAccount._id);
        return query(
          filter.$or
            ? history.complaint
            : filter.hardBounceCandidate
              ? history.bounce
              : history.sent,
        );
      },
      countDocuments: (filter: { createdAt: { $gte: Date } }) =>
        query(
          Date.now() - filter.createdAt.$gte.getTime() < day / 2 ? history.hourly : history.daily,
        ),
      findOne: () => ({ sort: () => query({ createdAt: new Date() }) }),
    },
    suppressionService: {
      emailDeliveryIssuesSince: async () => [{ contactId: null, address: 'reported@example.com' }],
    },
    campaignModel: {
      updateOne: (
        _filter: unknown,
        update: { $set: Record<string, { dayIndex: number; increases: number }> },
      ) => {
        const id = context.senderAccount._id.toString();
        progress.set(id, update.$set['balancedRampBySender.' + id]);
        return query({ modifiedCount: 1 });
      },
    },
    auditService: { record: () => undefined },
    pauseCampaignOnLimit: async () => undefined,
  });
  return { service, context, history, settings };
}

test('Balanced holds on hard bounces, complaints or inactivity, then resumes one step at a time', async () => {
  const { service, context, history } = workerFixture();
  const limit = async (days: number) => {
    const earned = await service['balancedIncreases'](context, at(days));
    return resolveEmailPreset(context.campaign, at(days), earned)?.dailyLimit;
  };
  assert.equal(await limit(0), 50);
  assert.equal(await limit(1), 70);
  assert.equal(await limit(1), 70);
  history.bounce = true;
  assert.equal(await limit(2), 70);
  history.bounce = false;
  assert.equal(await limit(2), 70);
  history.complaint = true;
  assert.equal(await limit(3), 70);
  history.complaint = false;
  history.sent = false;
  assert.equal(await limit(4), 70);
  history.sent = true;
  assert.equal(await limit(5), 90);
  context.senderAccount._id = new Types.ObjectId();
  assert.equal(await limit(5), 70);
});

test('worker enforces Balanced and tighter business or sender limits against rolling send counts', async () => {
  const { service, context, history, settings } = workerFixture();
  context.campaign.sendingProfileStartedAt = new Date();
  const check = () => service['checkLimitsAndPauseIfNeeded'](context);
  history.hourly = 24;
  history.daily = 49;
  assert.equal(await check(), null);
  history.hourly = 25;
  assert.equal((await check())?.message, 'Hourly sending limit reached: 25');
  history.hourly = 0;
  history.daily = 50;
  assert.equal((await check())?.message, 'Daily sending limit reached: 50');
  settings.dailyLimit = 30;
  assert.equal((await check())?.message, 'Daily sending limit reached: 30');
  context.senderAccount.email!.hourlyLimit = 8;
  history.hourly = 8;
  assert.equal((await check())?.message, 'Hourly sending limit reached: 8');
});

test('a delayed email job from before a pause cannot bypass the resumed schedule', async () => {
  const campaignId = new Types.ObjectId();
  const recipient = { campaignId, queuedAt: at(1) };
  const service: EmailService = Object.assign(Object.create(EmailService.prototype), {
    campaignRecipientModel: { findById: () => ({ exec: async () => recipient }) },
  });
  const outcome = await service.processSendJob(
    {
      campaignId: campaignId.toString(),
      campaignRecipientId: new Types.ObjectId().toString(),
      contactId: new Types.ObjectId().toString(),
      senderAccountId: new Types.ObjectId().toString(),
      queuedAt: start.getTime(),
    },
    { attempt: 1, maxAttempts: 1 },
  );
  assert.deepEqual(outcome, { type: 'noop' });
});
