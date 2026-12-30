import { Global, Logger, Module, OnModuleInit } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CampaignRecipient,
  CampaignRecipientSchema,
} from '../campaigns/schemas/campaign-recipient.schema';
import { Campaign, CampaignSchema } from '../campaigns/schemas/campaign.schema';
import { Contact, ContactSchema } from '../contacts/schemas/contact.schema';
import { EmailModule } from '../email/email.module';
import { Segment, SegmentSchema } from '../segments/schemas/segment.schema';
import {
  SenderAccount,
  SenderAccountSchema,
} from '../sender-accounts/schemas/sender-account.schema';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import {
  WorkspaceSettings,
  WorkspaceSettingsSchema,
} from '../settings/schemas/workspace-settings.schema';
import { AnalyticsAggregationProcessor } from './processors/analytics-aggregation.processor';
import { CampaignSchedulerProcessor } from './processors/campaign-scheduler.processor';
import { ContactImportProcessor } from './processors/contact-import.processor';
import { EmailSendProcessor } from './processors/email-send.processor';
import { WebhookProcessingProcessor } from './processors/webhook-processing.processor';
import { WhatsappSendProcessor } from './processors/whatsapp-send.processor';
import {
  QUEUE_DEFAULT_JOB_OPTIONS,
  QUEUE_WORKERS_ENABLED,
  REGISTERED_QUEUES,
} from './queue.constants';
import {
  BULLMQ_SHARED_CONNECTION,
  bullmqSharedConnectionProvider,
  QueueRedisConnectionProvider,
} from './queue.shared.providers';
import { QueueController } from './queue.controller';
import { QueueService } from './queue.service';
import { PriorityCampaignModule } from '../campaigns/priority/priority-campaign.module';

const queueProcessorProviders = QUEUE_WORKERS_ENABLED
  ? [
      ContactImportProcessor,
      CampaignSchedulerProcessor,
      EmailSendProcessor,
      WhatsappSendProcessor,
      WebhookProcessingProcessor,
      AnalyticsAggregationProcessor,
    ]
  : [];

class QueueRuntimeModeReporter implements OnModuleInit {
  private readonly logger = new Logger(QueueRuntimeModeReporter.name);

  onModuleInit(): void {
    if (!QUEUE_WORKERS_ENABLED) {
      this.logger.warn(
        'Queue workers are disabled in this process (QUEUE_WORKERS_ENABLED=false). Jobs will enqueue but not be processed here.',
      );
    }
  }
}

@Global()
@Module({
  imports: [
    PriorityCampaignModule,
    EmailModule,
    WhatsappModule,
    BullModule.forRootAsync({
      inject: [ConfigService, BULLMQ_SHARED_CONNECTION],
      useFactory: (configService: ConfigService, connection: Redis) => ({
        connection: connection as never,
        prefix: configService.get<string>('redis.keyPrefix', { infer: true }),
        skipVersionCheck: configService.get<boolean>('redis.skipVersionCheck', {
          infer: true,
        }),
        skipWaitingForReady: configService.get<boolean>('redis.skipWaitingForReady', {
          infer: true,
        }),
        defaultJobOptions: QUEUE_DEFAULT_JOB_OPTIONS,
      }),
      extraProviders: [QueueRedisConnectionProvider, bullmqSharedConnectionProvider],
    }),
    MongooseModule.forFeature([
      { name: Campaign.name, schema: CampaignSchema },
      { name: CampaignRecipient.name, schema: CampaignRecipientSchema },
      { name: SenderAccount.name, schema: SenderAccountSchema },
      { name: Contact.name, schema: ContactSchema },
      { name: Segment.name, schema: SegmentSchema },
      { name: WorkspaceSettings.name, schema: WorkspaceSettingsSchema },
    ]),
    BullModule.registerQueue(...REGISTERED_QUEUES.map((name) => ({ name }))),
  ],
  controllers: [QueueController],
  providers: [
    QueueService,
    QueueRuntimeModeReporter,
    ...queueProcessorProviders,
  ],
  exports: [BullModule, QueueService],
})
export class QueueModule {}
