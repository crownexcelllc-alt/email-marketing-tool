import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { QUEUE_WORKERS_ENABLED } from '../queue/queue.constants';
import { SenderAccountsModule } from '../sender-accounts/sender-accounts.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { WARMUP_QUEUE_NAME } from './constants/warmup.enums';
import { WarmupEvent, WarmupEventSchema } from './schemas/warmup-event.schema';
import { WarmupController } from './warmup.controller';
import { WarmupProcessor } from './warmup.processor';
import { WarmupService } from './warmup.service';

// The IMAP-driven engine (send/scan workers + the repeatable cycle scheduler)
// only runs in processes where queue workers are enabled.
const workerProviders = QUEUE_WORKERS_ENABLED ? [WarmupProcessor] : [];

@Module({
  imports: [
    AuthModule,
    // Re-uses the SenderAccount model + secrets (encrypt/decrypt) service.
    SenderAccountsModule,
    WorkspacesModule,
    MongooseModule.forFeature([{ name: WarmupEvent.name, schema: WarmupEventSchema }]),
    BullModule.registerQueue({ name: WARMUP_QUEUE_NAME }),
  ],
  controllers: [WarmupController],
  providers: [WarmupService, ...workerProviders],
  exports: [WarmupService],
})
export class WarmupModule {}
