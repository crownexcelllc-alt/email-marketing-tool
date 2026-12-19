/**
 * Resume a portal-limit-paused campaign immediately.
 *
 * Usage:
 *   node scratch/resume-campaign-now.js <campaignId>
 *
 * This keeps the sender's configured limits, removes the campaign-only cap/ramp
 * that caused the pause, and enqueues the scheduler on the current server's Redis.
 */
const mongoose = require('mongoose');
const Redis = require('ioredis');
const { Queue } = require('bullmq');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../.env') });

const campaignId = process.argv[2];
if (!campaignId || !/^[a-f\d]{24}$/i.test(campaignId)) {
  console.error('Usage: node scratch/resume-campaign-now.js <campaignId>');
  process.exit(1);
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const _id = new mongoose.Types.ObjectId(campaignId);
  const campaign = await db.collection('campaigns').findOne({ _id });

  if (!campaign) throw new Error(`Campaign ${campaignId} was not found.`);
  if (campaign.status !== 'paused' && campaign.status !== 'running') {
    throw new Error(`Campaign is ${campaign.status}; expected paused or running.`);
  }

  const sender = await db.collection('sender_accounts').findOne(
    { _id: campaign.senderAccountIds?.[0] },
    { projection: { 'email.dailyLimit': 1 } },
  );
  const dailyLimit = sender?.email?.dailyLimit || 275;
  const now = new Date();

  const result = await db.collection('campaigns').updateOne(
    { _id, status: { $in: ['paused', 'running'] } },
    {
      $set: {
        status: 'running',
        dailyCap: dailyLimit,
        rampEnabled: false,
        stoppedAt: null,
        stopReason: null,
        limitFailedAt: null,
        limitResumeAt: null,
        resentAt: now,
        'stats.lastStartedAt': now,
        'stats.limitFailedRecipients': 0,
      },
    },
  );
  if (!result.matchedCount) throw new Error('Campaign was not updated.');

  await db.collection('campaign_recipients').updateMany(
    { campaignId: _id, status: { $in: ['pending', 'queued', 'sending'] } },
    { $set: { status: 'pending', failedAt: null, failureReason: '' } },
  );

  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    db: Number(process.env.REDIS_DB || 0),
  });
  const queue = new Queue('campaign-scheduler', {
    connection: redis,
    prefix: process.env.BULLMQ_PREFIX || 'marketing-platform',
  });
  const emailQueue = new Queue('email-send', {
    connection: redis,
    prefix: process.env.BULLMQ_PREFIX || 'marketing-platform',
  });
  // Remove stale delayed/waiting jobs created before the campaign was paused.
  // They point at recipients that were reset to pending and otherwise become no-op attempts.
  const staleJobs = await emailQueue.getJobs(['waiting', 'delayed', 'paused']);
  for (const staleJob of staleJobs) {
    if (staleJob.data?.campaignId === campaignId) {
      await staleJob.remove();
    }
  }
  const job = await queue.add(
    'campaign-scheduler.tick',
    { campaignId, workspaceId: String(campaign.workspaceId) },
    { jobId: `campaign-manual-resume-${campaignId}-${Date.now()}` },
  );

  console.log(`Campaign ${campaign.name} is running.`);
  console.log(`Portal daily cap: ${dailyLimit}; scheduler job: ${job.id}`);
  await emailQueue.close();
  await queue.close();
  await redis.quit();
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  try { await mongoose.disconnect(); } catch {}
  process.exitCode = 1;
});
