import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Campaign, CampaignSchema } from '../schemas/campaign.schema';
import { CampaignRecipient, CampaignRecipientSchema } from '../schemas/campaign-recipient.schema';
import { PriorityCampaignService } from './priority-campaign.service';

/**
 * Standalone on purpose: QueueService and AuditService are global, so this
 * module imports nothing internal and can be imported by CampaignsModule,
 * EmailModule and WhatsappModule without circular dependencies.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Campaign.name, schema: CampaignSchema },
      { name: CampaignRecipient.name, schema: CampaignRecipientSchema },
    ]),
  ],
  providers: [PriorityCampaignService],
  exports: [PriorityCampaignService],
})
export class PriorityCampaignModule {}
