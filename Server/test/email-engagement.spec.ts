import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { createConnection, Types } from 'mongoose';
import { injectEmailTrackingPlaceholders } from '../src/modules/email/email-template.utils';
import { engagementTotals } from '../src/modules/tracking/recipient-engagement';
import { TrackingLinkService } from '../src/modules/tracking/tracking-link.service';
import { TrackingTokenService } from '../src/modules/tracking/tracking-token.service';

test('unsubscribe links bypass click wrapping and remain intact', () => {
  const config = new ConfigService({
    app: { apiPrefix: 'api', nodeEnv: 'production' },
    tracking: { baseUrl: 'https://mail.example.org/api/' },
    security: { trackingTokenSecret: 'test'.repeat(10) },
  });
  const links = new TrackingLinkService(new TrackingTokenService(config), config);
  const unsubscribeUrl = links.generateUnsubscribeUrl({
    campaignId: 'campaign',
    campaignRecipientId: 'recipient',
    contactId: 'contact',
  });
  const input = {
    trackOpens: true,
    trackClicks: true,
    html: `<body><a href="${unsubscribeUrl}">Unsubscribe</a></body>`,
    text: unsubscribeUrl,
  };
  const tracked = links.applyTrackingToEmailContent({
    ...input,
    ...injectEmailTrackingPlaceholders({ ...input, unsubscribeUrl }),
    trackingBaseUrl: 'https://mail.example.org',
    campaignId: 'campaign',
    campaignRecipientId: 'recipient',
    contactId: 'contact',
  });
  assert.ok(!tracked.html.includes('/tracking/click/'));
  assert.ok(!tracked.text.includes('{{TRACKED_LINK:'));
  assert.equal(tracked.html.split(unsubscribeUrl).length - 1, 1);
  assert.equal(tracked.text.split(unsubscribeUrl).length - 1, 1);
  assert.ok(tracked.html.includes(`href="${unsubscribeUrl}"`));
});

test('campaign email links preserve the configured public API path exactly once', () => {
  const config = new ConfigService({
    app: { apiPrefix: 'api', nodeEnv: 'production' },
    tracking: { baseUrl: 'https://mail.example.org/api/' },
    security: { trackingTokenSecret: 'test'.repeat(10) },
  });
  const links = new TrackingLinkService(new TrackingTokenService(config), config);
  const input = {
    trackOpens: true,
    trackClicks: true,
    html: '<body><a href="https://example.org">Read</a></body>',
    text: '',
  };
  const { html } = links.applyTrackingToEmailContent({
    ...input,
    ...injectEmailTrackingPlaceholders(input),
    trackingBaseUrl: 'https://mail.example.org',
    campaignId: 'campaign',
    campaignRecipientId: 'recipient',
    contactId: 'contact',
  });
  assert.ok(html.includes('src="https://mail.example.org/api/tracking/open/'));
  assert.ok(html.includes('href="https://mail.example.org/api/tracking/click/'));
});

// Run with TEST_MONGO_PORT set to a local MongoDB port. Never use the application database.
const port = process.env.TEST_MONGO_PORT;
test('only current sent recipients count once toward each rate', { skip: !port }, async () => {
  const id = () => new Types.ObjectId();
  const connection = await createConnection('mongodb://127.0.0.1:' + Number(port), {
    dbName: 'test_engagement_' + id(),
    serverSelectionTimeoutMS: 3000,
  }).asPromise();
  try {
    const workspaceId = id();
    const campaignId = id();
    const [first, second, failed, removed] = [id(), id(), id(), id()];
    const recipients = connection.collection('recipients');
    await recipients.insertMany(
      [first, second, failed].map((_id) => ({
        _id,
        workspaceId,
        campaignId,
        status: _id === failed ? 'failed' : 'sent',
      })),
    );
    const events = connection.collection('events');
    await events.insertMany([
      ...[first, first, second, failed, removed].map((campaignRecipientId) => ({
        campaignId,
        campaignRecipientId,
        eventType: 'open',
      })),
      ...[second, second].map((campaignRecipientId) => ({
        campaignId,
        campaignRecipientId,
        eventType: 'click',
      })),
    ]);
    const result = await events
      .aggregate(engagementTotals('recipients', workspaceId, campaignId))
      .toArray();
    assert.deepEqual(result, [
      { _id: null, openCount: 3, uniqueOpenCount: 2, clickCount: 2, uniqueClickCount: 1 },
    ]);
    assert.deepEqual(
      await events.aggregate(engagementTotals('recipients', id(), campaignId)).toArray(),
      [],
    );
  } finally {
    await connection.dropDatabase();
    await connection.close();
  }
});
